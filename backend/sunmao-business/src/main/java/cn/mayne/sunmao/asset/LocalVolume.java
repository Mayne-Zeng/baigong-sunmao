package cn.mayne.sunmao.asset;

import cn.mayne.sunmao.problem.Problem;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributeView;
import java.util.*;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardOpenOption.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static cn.mayne.sunmao.asset.AssetCode.*;
import static cn.mayne.sunmao.problem.Problem.require;
import static cn.mayne.sunmao.identity.WorkspaceTransaction.fingerprint;

/** Neither a path nor a marker alone identifies a mounted store. No implicit initialization. */
public final class LocalVolume {
    static final int MAX = 4 * 1024 * 1024;
    private final Path root;
    private final String source;
    private final String id;

    public LocalVolume(String directory, String source, String id) {
        this.root = Path.of(directory);
        this.source = source;
        this.id = UUID.fromString(id).toString();
        require(root.isAbsolute() && root.getParent()!=null && !source.isBlank(), STORAGE_UNAVAILABLE);
    }
    public String id() { return id; }
    public boolean distinct(LocalVolume other) {
        return !id.equals(other.id) && !source.equals(other.source) && !root.equals(other.root);
    }
    private void mounted() throws IOException {
        require(root.toRealPath().equals(root) && Files.getFileStore(root).name().equals(source)
                && !Files.getFileStore(root.getParent()).name().equals(source), STORAGE_UNAVAILABLE);
    }
    private void verify(SecureDirectoryStream<Path> dir) throws IOException {
        mounted();
        var actual = Files.readAttributes(root, java.nio.file.attribute.BasicFileAttributes.class, NOFOLLOW_LINKS);
        var opened = dir.getFileAttributeView(BasicFileAttributeView.class).readAttributes();
        require(actual.fileKey()!=null && actual.fileKey().equals(opened.fileKey())
                && id.equals(read(dir,Path.of(".sunmao-volume"),64).strip()), STORAGE_UNAVAILABLE);
    }
    private static String read(SecureDirectoryStream<Path> dir, Path name, int limit) throws IOException {
        var attr = dir.getFileAttributeView(name,BasicFileAttributeView.class,NOFOLLOW_LINKS).readAttributes();
        require(attr.isRegularFile() && attr.size()>0 && attr.size()<=limit, STORAGE_UNAVAILABLE);
        try (var channel=dir.newByteChannel(name,Set.of(READ,NOFOLLOW_LINKS))) {
            var buffer=ByteBuffer.allocate((int)attr.size()+1);
            while (buffer.hasRemaining() && channel.read(buffer)>=0) { /* read through EOF */ }
            require(buffer.position()==attr.size(), STORAGE_UNAVAILABLE);
            return UTF_8.newDecoder().decode(buffer.flip()).toString();
        }
    }
    public void check() { access(null,null); }
    String access(AssetMapper.File file,String create) {
        try {
            mounted();
            try (var stream=Files.newDirectoryStream(root)) {
                if (!(stream instanceof SecureDirectoryStream<Path> dir)) throw new Problem(STORAGE_UNAVAILABLE);
                verify(dir);
                if (file==null) return "";
                Path name=Path.of(UUID.fromString(file.ref()).toString());
                if (create!=null) {
                    try (var channel=dir.newByteChannel(name,Set.of(CREATE_NEW,WRITE,NOFOLLOW_LINKS))) {
                        var bytes=UTF_8.encode(create);
                        while (bytes.hasRemaining()) channel.write(bytes);
                        ((FileChannel)channel).force(true);
                    } catch (FileAlreadyExistsException existing) {
                        // A prior interrupted copy may have created the object. Never overwrite it.
                        require(create.equals(read(dir,name,4 * MAX)), STORAGE_UNAVAILABLE);
                    }
                    try (var directory=FileChannel.open(root,READ,NOFOLLOW_LINKS)) { directory.force(true); }
                }
                String content=read(dir,name,4 * MAX);
                require(content.getBytes(UTF_8).length==file.size() && fingerprint(content).equals(file.digest()),
                        STORAGE_UNAVAILABLE);
                verify(dir);
                return content;
            }
        } catch (IOException | UnsupportedOperationException e) {
            throw new Problem(STORAGE_UNAVAILABLE);
        }
    }
}
