package cn.mayne.sunmao.asset;

import cn.mayne.sunmao.identity.IdentityService.Request;
import cn.mayne.sunmao.identity.WorkspaceTransaction;
import cn.mayne.sunmao.problem.Problem;
import java.util.*;
import java.nio.charset.StandardCharsets;

import static cn.mayne.sunmao.asset.AssetCode.*;
import static cn.mayne.sunmao.asset.AssetStorage.Mode.*;
import static cn.mayne.sunmao.asset.LibraryContent.*;
import static cn.mayne.sunmao.asset.LibraryMapper.*;
import static cn.mayne.sunmao.identity.WorkspaceTransaction.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

/** Owner-scoped library. Both passes resolve the exact same immutable objects independently. */
public final class PersonalLibrary {
    private static final Set<String> READ=Set.of("library","sources","source","personal","point");
    private static final Set<String> WRITE=Set.of("receiveSource","createPersonal","savePersonal","copyPersonal");
    public static boolean handles(Request r) {
        return READ.contains(r.op()) || WRITE.contains(r.op()) || r.op().equals("commandResult")
                && r.body().get("operationId") instanceof String op && WRITE.contains(op);
    }

    private final WorkspaceTransaction tx;
    private final AssetStorage storage;
    private final AssetStorage.Batch batch;
    private final LibraryMapper db;
    private final long org,user;
    private final Request request;
    private final Map<String,Object> body;
    private final String op,scope,key;
    private String signature;

    public PersonalLibrary(WorkspaceTransaction tx, LibraryMapper db,AssetStorage storage,
                           AssetStorage.Batch batch,Request request) {
        this.tx=tx;
        this.storage=storage;
        this.batch=batch;
        this.db=db;
        this.request=request;
        org=tx.org();
        user=tx.actor();
        body=request.body();
        boolean lookup=request.op().equals("commandResult");
        op=lookup ? value(body,"operationId",60) : request.op();
        scope=Set.of("library","sources","receiveSource","createPersonal").contains(op)
                ? "collection."+op : reference(lookup ? value(body,"scope",64) : request.target());
        key=lookup ? value(body,"key",160) : request.key();
        if (lookup) require(scope.equals(body.get("scope")) && body.size()==3,INVALID_INPUT);
        tx.target(scope);
        tx.authority("personal.owner");
    }

    private Personal asset(String ref) {
        var asset=db.personal(org,user,reference(ref));
        require(asset!=null,NOT_FOUND);
        return asset;
    }
    private Source source(String ref) {
        var source=db.personalSource(org,user,reference(ref));
        require(source!=null,NOT_FOUND);
        return source;
    }
    private void checkReceipt(String id) {
        if (op.equals("receiveSource")) source(id);
        else asset(id);
    }
    public Map<String,Object> execute() {
        require(storage.enabled(),STORAGE_UNAVAILABLE);
        if (READ.contains(op)) return read();
        if (!scope.startsWith("collection.")) asset(scope);
        var prior=tx.original(op,scope,key);
        if (prior!=null) checkReceipt((String)prior.result().get("id"));
        if (request.op().equals("commandResult")) {
            if (prior==null) return Map.of("state","unknown","operationId",op,"traceId",tx.trace());
            return Map.of("state","committed","operationId",op,"traceId",prior.trace(),"result",prior.result());
        }
        signature=fingerprint(JSON.writeValueAsString(List.of(op,scope,
                Objects.toString(request.version(),""),new TreeMap<>(body))));
        if (prior!=null) {
            require(signature.equals(prior.fingerprint()),KEY_CONFLICT);
            return prior.result();
        }
        return switch(op) {
            case "receiveSource" -> receive();
            case "createPersonal","savePersonal" -> save();
            case "copyPersonal" -> copy();
            default -> throw new Problem(NOT_FOUND);
        };
    }

    private AssetMapper.File stage(String input) {
        long bytes=input.getBytes(StandardCharsets.UTF_8).length;
        var file=new AssetMapper.File(batch.fileRef,batch.fileRef,fingerprint(input),bytes,storage.primaryId());
        batch.load(List.of(file),STAGE,false,input);
        return file;
    }
    private Map<String,Object> receive() {
        object(body,"path","origin","content");
        String name=path(value(body,"path",360)), label=value(body,"origin",240).strip();
        require(!label.isEmpty(),INVALID_INPUT);
        String encoded=value(body,"content",16*1024*1024);
        var raw=decode(encoded);
        var file=stage(encoded.isEmpty() ? "~" : encoded);
        if (!batch.ready()) return Map.of();
        String digest=sha(raw);
        updated(db.receiveSource(org,user,file,name,label,digest,raw.length));
        return tx.finish(key,signature,file.ref(),1,op,Map.of("digest",digest,"size",raw.length));
    }

    private List<Point> history(Personal asset) {
        return db.personalHistory(org,user,asset.id(),storage.secondaryId());
    }
    private Point point(Personal asset,String key) {
        return history(asset).stream().filter(p->Long.toString(p.key()).equals(key))
                .findFirst().orElseThrow(()->new Problem(NOT_FOUND));
    }
    private Map<String,Object> metadata(Source s) {
        return Map.of("id",s.ref(),"path",s.path(),"origin",s.origin(),"sha",s.sha(),
                "size",s.size(),"received",s.received().toInstant().toString(),"uploader",s.uploader());
    }
    private Map<String,Object> metadata(Point p) {
        var fields=new LinkedHashMap<String,Object>();
        fields.put("key",p.key());
        fields.put("version",p.version());
        fields.put("versionLabel",p.versionLabel());
        fields.put("name",p.name());
        fields.put("description",p.description());
        fields.put("reason",p.reason());
        fields.put("saved",p.saved().toInstant().toString());
        fields.put("author",p.author());
        fields.put("replicated",p.replicated());
        fields.put("digest",p.digest());
        return fields;
    }
    private static String encoded(Source s,Map<String,String> data) {
        String stored=data.get(s.ref());
        require(stored!=null,STORAGE_UNAVAILABLE);
        String encoded=stored.equals("~")?"":stored;
        byte[] bytes=decode(encoded);
        require(bytes.length==s.size() && s.sha().equals(sha(bytes)),STORAGE_UNAVAILABLE);
        return encoded;
    }
    private Map<String,Object> read() {
        if (op.equals("library")) return Map.of("items",db.personalAssets(org,user),"replica",storage.replicated());
        if (op.equals("sources")) return Map.of("items",db.personalSources(org,user).stream().map(this::metadata).toList());
        if (op.equals("source")) {
            var source=source(scope);
            boolean backup=storage.replicated() && db.sourceCopy(org,user,source.id(),storage.secondaryId());
            boolean expand=Boolean.TRUE.equals(body.get("unpack"));
            var data=batch.process(List.of(source.file()),backup,objects -> {
                String raw=encoded(source,objects);
                if (!expand) return Map.of("content",raw,"text",String.valueOf(text(source.path(),decode(raw))));
                var pieces=new LinkedHashMap<String,String>();
                require(source.path().toLowerCase(Locale.ROOT).endsWith(".zip"),FILE_REJECTED);
                unpack(decode(raw)).forEach((name,bytes)->pieces.put(name,
                    (text(name,bytes)?"T":"B")+Base64.getEncoder().encodeToString(bytes)));
                return pieces;
            });
            if (!batch.ready()) return Map.of();
            var result=new LinkedHashMap<>(metadata(source));
            if (expand) {
                var entries=new ArrayList<Map<String,Object>>();
                data.forEach((path,encoded)->entries.add(Map.of("path",path,
                        "content",encoded.substring(1),"text",encoded.startsWith("T"))));
                result.put("entries",entries);
            } else {
                result.put("content",data.get("content"));
                result.put("text",Boolean.parseBoolean(data.get("text")));
            }
            return result;
        }
        var asset=asset(scope);
        if (op.equals("personal"))
            return Map.of("id",scope,"type",asset.type(),"seq",asset.seq(),"owner",tx.person(),
                    "replica",storage.replicated(),"points",history(asset).stream().map(this::metadata).toList());
        var p=point(asset,value(body,"key",20));
        var sources=db.snapshotSources(org,user,p.id());
        var files=new ArrayList<AssetMapper.File>();
        files.add(p.file());
        sources.forEach(s->files.add(s.file()));
        var data=batch.load(files,AssetStorage.Mode.READ,p.replicated(),null);
        if (!batch.ready()) return Map.of();
        var payload=JSON.readValue(data.get(p.ref()),Map.class);
        var result=new LinkedHashMap<>(metadata(p));
        result.put("id",scope);
        result.put("content",payload);
        result.put("sources",sources.stream().map(this::metadata).toList());
        result.put("links",db.personalLinks(org,user,p.id()));
        return result;
    }

    private Map<String,Object> save() {
        if (body.containsKey("changeKind"))
            object(body,"type","name","description","reason","publish","content","links","changeKind");
        else object(body,"type","name","description","reason","publish","content","links");
        boolean create=op.equals("createPersonal");
        String type=value(body,"type",5);
        require(TYPES.containsKey(type) && body.get("publish") instanceof Boolean,INVALID_INPUT);
        boolean publish=Boolean.TRUE.equals(body.get("publish"));
        String name=value(body,"name",120).strip(),description=value(body,"description",2000).strip();
        String reason=value(body,"reason",500).strip();
        require(!name.isEmpty(),INVALID_INPUT);
        var current=create ? null : asset(scope);
        if (!create) {
            version(request.version(),current.seq());
            require(current.type().equals(type),INVALID_INPUT);
        }
        // Reject an invalid level before either pass can stage bytes on the volume.
        Long number=null;
        if (publish) number=create ? 1L : db.lastVersion(org,user,current.id())+1;
        String level=ReleaseLevel.level(body,number!=null && number>1);
        if (publish && reason.isEmpty()) reason=ReleaseLevel.summary(level);
        var content=object(body.get("content"),"schema","entry","files","imports");
        String string=JSON.writeValueAsString(content);
        require(string.getBytes(StandardCharsets.UTF_8).length<=LocalVolume.MAX,FILE_REJECTED);
        var sources=new LinkedHashMap<String,Source>();
        long size=0;
        for (String ref:references(content)) {
            Source s=source(ref);
            sources.put(ref,s);
            size+=s.size();
        }
        require(size<=24*1024*1024,FILE_REJECTED);
        var links=new LinkedHashMap<Long,Set<String>>();
        var targets=new HashSet<String>();
        int count=0;
        for (Object item:list(body.get("links"),100)) {
            var link=object(item,"asset","version","purpose");
            String other=value(link,"asset",36),purpose=value(link,"purpose",20);
            require(link.get("version") instanceof Number,DEPENDENCY_CONFLICT);
            require(!scope.equals(other) && Set.of("runtime","verification","history").contains(purpose),
                    DEPENDENCY_CONFLICT);
            var target=asset(other);
            var selected=history(target).stream().filter(p->p.version()!=null &&
                    p.version().toString().equals(String.valueOf(link.get("version")))).findFirst()
                    .orElseThrow(()->new Problem(DEPENDENCY_CONFLICT));
            if (!links.containsKey(selected.id())) require(targets.add(other),DEPENDENCY_CONFLICT);
            require(links.computeIfAbsent(selected.id(),id->new TreeSet<>()).add(purpose),DEPENDENCY_CONFLICT);
            count++;
        }
        batch.process(sources.values().stream().map(Source::file).toList(),false,data->{
            Map<String,String> raw=new HashMap<>();
            sources.forEach((id,source)->raw.put(id,encoded(source,data)));
            check(type,content,sources,raw,publish);
            return Map.of();
        });
        var file=stage(string);
        if (!batch.ready()) return Map.of();
        if (create) {
            String ref=UUID.randomUUID().toString();
            updated(db.createPersonal(org,user,ref,type));
            current=asset(ref);
        } else updated(db.advancePersonal(org,user,current));
        long seq=create?1:current.seq()+1;
        long id=db.addPersonalPoint(org,user,current.id(),seq,number,name,description,reason,level,
                file,sources.size(),count);
        for (var source:sources.values()) updated(db.personalOrigin(org,user,id,source.id()));
        for (var link:links.entrySet()) for (String purpose:link.getValue())
            updated(db.personalDependency(org,user,id,link.getKey(),purpose));
        updated(db.freezePersonal(org,user,id));
        return tx.finish(key,signature,current.ref(),seq,op+"/"+seq,Map.of("revision",Long.toString(seq),"digest",file.digest()));
    }

    private Map<String,Object> copy() {
        object(body,"key");
        require(storage.replicated(),LOCATION_UNKNOWN);
        var asset=asset(scope);
        var p=point(asset,value(body,"key",20));
        require(p.version()!=null,INVALID_INPUT);
        var files=new ArrayList<AssetMapper.File>();
        files.add(p.file());
        db.snapshotSources(org,user,p.id()).forEach(s->files.add(s.file()));
        batch.load(files,p.replicated()?CHECK_SECONDARY:COPY,true,null);
        if (!batch.ready()) return Map.of();
        if (!p.replicated()) db.copyPersonal(org,user,p.id(),storage.secondaryId());
        return tx.finish(key,signature,scope,p.key(),op+"/"+p.key(),Map.of("revision",Long.toString(p.key()),"digest",p.digest()));
    }

}
