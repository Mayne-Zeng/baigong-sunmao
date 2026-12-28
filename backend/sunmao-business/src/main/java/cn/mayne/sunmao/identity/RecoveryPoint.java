package cn.mayne.sunmao.identity;

import cn.mayne.sunmao.problem.Problem;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.util.List;
import java.util.UUID;

import static cn.mayne.sunmao.problem.CommonCode.HOLD_REQUIRED;
import static cn.mayne.sunmao.problem.Problem.require;
import static java.nio.charset.StandardCharsets.UTF_8;

// The deployment directory is shared by the nodes, never restored from a database backup.
record RecoveryPoint(Path directory, UUID deployment) {
    private Path point() { return directory.resolve("current"); }

    void verify(IdentityMapper.Checkpoint row) {
        try {
            require(row != null && deployment.toString().equals(row.deployment()), HOLD_REQUIRED);
            List<String> fields = Files.readAllLines(point(), UTF_8);
            require(fields.size() == 6 && fields.get(0).equals(row.deployment())
                    && fields.get(1).equals(row.generation()), HOLD_REQUIRED);
        } catch (IOException failure) {
            throw new Problem(HOLD_REQUIRED);
        }
    }

    String consume() throws IOException {
        Path permit = directory.resolve("permit");
        require(!Files.exists(point()) && Files.readString(permit).strip().equals(deployment.toString()), HOLD_REQUIRED);
        Files.move(permit, directory.resolve("consumed"));
        return advance("none", "bootstrap", "policy", UUID.randomUUID().toString());
    }

    String advance(String previous, String action, String scope, String trace) {
        String generation = UUID.randomUUID().toString();
        try {
            Path temp = Files.createTempFile(directory, "intent-", ".tmp");
            var data = ByteBuffer.wrap(String.join("\n", deployment.toString(), generation, previous,
                    action, scope, trace).getBytes(UTF_8));
            try (var file = FileChannel.open(temp, StandardOpenOption.WRITE)) {
                while (data.hasRemaining()) file.write(data);
                file.force(true);
            }
            Files.move(temp, point(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            try (var dir = FileChannel.open(directory, StandardOpenOption.READ)) {
                dir.force(true);
            }
            return generation;
        } catch (IOException failure) {
            throw new Problem(HOLD_REQUIRED);
        }
    }
}
