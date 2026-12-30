package cn.mayne.sunmao.asset;

import cn.mayne.sunmao.identity.IdentityService.Request;
import cn.mayne.sunmao.identity.WorkspaceTransaction;
import cn.mayne.sunmao.problem.Problem;
import tools.jackson.databind.json.JsonMapper;

import java.util.*;
import java.nio.charset.StandardCharsets;

import static cn.mayne.sunmao.asset.AssetCode.*;
import static cn.mayne.sunmao.asset.AssetMapper.*;
import static cn.mayne.sunmao.asset.AssetStorage.Mode.*;
import static cn.mayne.sunmao.identity.WorkspaceTransaction.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

/** Recompute scope in both short transactions. The second pass may only consume the same immutable bytes. */
public final class AssetWorkspace {
    private static final JsonMapper JSON=JsonMapper.builder().build();
    private static final Set<String> READ=Set.of("assets","searchAssets","asset","revision","readOriginal",
            "assetDraft","readFile","fileContent","lookupExternal");
    private static final Set<String> WRITE=Set.of("stageFile","prepareManifest","registerAsset","newAssetDraft",
            "editAssetDraft","revise","addLocation","listPublic");


    public record Access(long product,String ref,long seq,boolean editor) {}
    public interface Products {
        Access access(String product);
        List<Access> visible();
        void advance(Access p);
    }
    public static boolean handles(Request r) {
        return READ.contains(r.op()) || WRITE.contains(r.op()) || r.op().equals("commandResult")
                && r.body().get("operationId") instanceof String op && WRITE.contains(op);
    }

    private final AssetMapper db;
    private final Products products;
    private final WorkspaceTransaction tx;
    private final AssetStorage storage;
    private final AssetStorage.Batch batch;
    private final long org;
    private final long actor;
    private final String op;
    private final String scope;
    private final String key;
    private final String expected;
    private final Map<String,Object> body;
    private final boolean lookup;
    private String hash;
    private final cn.mayne.sunmao.problem.ProblemCode conflict;

    public AssetWorkspace(WorkspaceTransaction tx, AssetMapper db, Products products, AssetStorage storage,
                          AssetStorage.Batch batch, Request request, cn.mayne.sunmao.problem.ProblemCode conflict) {
        this.tx=tx;
        this.db=db;
        this.products=products;
        this.storage=storage;
        this.batch=batch;
        this.org=tx.org();
        this.actor=tx.actor();
        this.conflict=conflict;
        body=request.body();
        lookup=request.op().equals("commandResult");
        op=lookup ? text("operationId") : request.op();
        expected=request.version();
        key=lookup ? text("key") : request.key();
        scope=Set.of("assets","searchAssets","stageFile","prepareManifest","registerAsset").contains(op)
                ? "collection."+op : reference(lookup ? text("scope") : request.target());
        if (lookup) require(scope.equals(text("scope")) && body.size()==3,INVALID_INPUT);
        tx.target(scope);
    }

    private static String uuid() { return UUID.randomUUID().toString(); }
    private static String string(Map<?,?> fields,String name) {
        require(fields.get(name) instanceof String s && !s.isBlank() && s.length()<=500 && !s.contains("\0"),INVALID_INPUT);
        return (String)fields.get(name);
    }
    private String text(String name) { return string(body,name); }
    private static long number(String value) {
        require(value.matches("[1-9][0-9]{0,15}"),INVALID_INPUT);
        return Long.parseLong(value);
    }
    private Access access(String ref) {
        var p=products.access(reference(ref));
        require(p!=null,NOT_FOUND);
        tx.authority(p.editor() ? "product.editor" : "product.member");
        return p;
    }
    private boolean editable(Asset a) {
        return access(a.product()).editor() || a.owner().equals(tx.person());
    }
    private Asset asset(String id,boolean edit) {
        var a=db.asset(org,reference(id));
        require(a!=null,NOT_FOUND);
        boolean canEdit=editable(a);
        require(!edit || canEdit,NOT_FOUND);
        return a;
    }
    private Draft draft(String id,boolean open) {
        var d=db.assetDraft(org,reference(id));
        require(d!=null,NOT_FOUND);
        asset(d.asset(),true);
        require(!open || d.status().equals("editing"),VERSION_CHANGED);
        return d;
    }
    private Access target(String product,String ref) {
        Access p=access(product);
        var a=db.asset(org,reference(ref));
        if (a!=null) require(a.productId()==p.product() && editable(a),NOT_FOUND);
        return p;
    }
    private void authorizeReceipt(String id) {
        switch (op) {
            case "stageFile" -> {
                Stored f=db.stored(org,id);
                require(f!=null && f.actor()==actor,NOT_FOUND);
                target(f.product(),f.asset());
            }
            case "prepareManifest" -> {
                Manifest m=manifest(id);
                require(m.actor()==actor,NOT_FOUND);
                target(m.productRef(),m.asset());
            }
            case "registerAsset" -> asset(id,true);
            case "editAssetDraft" -> draft(scope,false);
            case "listPublic" -> require(access(scope).editor(),NOT_FOUND);
            default -> asset(scope,true);
        }
    }
    public Map<String,Object> execute() {
        require(storage.enabled(),STORAGE_UNAVAILABLE);
        if (READ.contains(op)) return read();
        var prior=tx.original(op,scope,key);
        if (prior!=null) authorizeReceipt((String)prior.result().get("id"));
        if (lookup) {
            if (prior==null) {
                if (!scope.startsWith("collection.")) authorizeReceipt(scope);
                return Map.of("state","unknown","operationId",op,"traceId",tx.trace());
            }
            return Map.of("state","committed","operationId",op,"traceId",prior.trace(),"result",prior.result());
        }
        hash=fingerprint(JSON.writeValueAsString(List.of(op,scope,expected==null ? "" : expected,new TreeMap<>(body))));
        if (prior!=null) {
            require(prior.fingerprint().equals(hash),KEY_CONFLICT);
            return prior.result();
        }
        return switch (op) {
            case "stageFile" -> stage();
            case "prepareManifest" -> prepare();
            case "registerAsset" -> register();
            case "editAssetDraft" -> edit();
            case "newAssetDraft" -> start();
            case "revise" -> seal();
            case "addLocation" -> locate();
            case "listPublic" -> listPublic();
            default -> throw new Problem(NOT_FOUND);
        };
    }

    private Map<String,Object> saved(String id,long version,Map<String,Object> fields) {
        return tx.finish(key,hash,id,version,op+"/"+version,fields);
    }
    private List<Revision> history(Asset a) { return db.revisions(org,a,storage.secondaryId()); }
    private Revision revision(Asset a,long n) {
        return history(a).stream().filter(r->r.number()==n).findFirst().orElseThrow(()->new Problem(NOT_FOUND));
    }
    private Manifest manifest(String id) {
        var m=db.manifestByRef(org,reference(id));
        require(m!=null,NOT_FOUND);
        return m;
    }
    private static String digest(List<File> files) {
        var entries=new TreeMap<String,String>();
        long size=0;
        for (var f:files) {
            String path=f.path();
            require(path.length()<=180 && path.matches("[a-zA-Z0-9._一-龥-]+(/[a-zA-Z0-9._一-龥-]+)*")
                    && !Arrays.asList(path.split("/")).contains(".") && !Arrays.asList(path.split("/")).contains("..")
                    && entries.put(path,f.digest())==null,FILE_REJECTED);
            size+=f.size();
        }
        require(size<=LocalVolume.MAX && entries.containsKey("index.md"),FILE_REJECTED);
        for (String path:entries.keySet())
            for (int i=path.indexOf('/');i>=0;i=path.indexOf('/',i+1))
                require(!entries.containsKey(path.substring(0,i)),FILE_REJECTED);
        return fingerprint(JSON.writeValueAsString(entries));
    }
    private List<File> checked(long product,String asset,long id,String hash) {
        var files=db.files(org,product,asset,id);
        require(digest(files).equals(hash),STORAGE_UNAVAILABLE);
        return files;
    }
    private Map<String,String> content(Asset a,Revision r) {
        return batch.load(checked(a.productId(),a.ref(),r.manifest(),r.digest()),READ_MODE,r.backup(),null);
    }
    private static final AssetStorage.Mode READ_MODE=AssetStorage.Mode.READ;
    private void validate(Manifest m,String category) {
        var files=checked(m.product(),m.asset(),m.id(),m.digest());
        require(!category.equals("skill") || files.stream().anyMatch(f->f.path().equals("SKILL.md")),FILE_REJECTED);
        batch.load(files,CHECK_PRIMARY,false,null);
    }

    private Map<String,Object> stage() {
        var ref=reference(text("assetId"));
        var p=target(text("productId"),ref);
        require(body.get("content") instanceof String,FILE_REJECTED);
        String content=(String)body.get("content");
        int size=content.getBytes(StandardCharsets.UTF_8).length;
        require(!content.isBlank() && content.indexOf(0)<0 && size<=LocalVolume.MAX,FILE_REJECTED);
        var f=new File(batch.fileRef,"",fingerprint(content),size,storage.primaryId());
        batch.load(List.of(f),STAGE,false,content);
        if (!batch.ready()) return Map.of();
        updated(db.storeFile(org,p.product(),new Stored(0,f.ref(),p.ref(),ref,actor,f.volume(),f.digest(),size)));
        return saved(f.ref(),1,Map.of("fileRef",f.ref(),"digest",f.digest(),"size",size,"scan","verified"));
    }

    private Map<String,Object> prepare() {
        String ref=reference(text("assetId"));
        Access p=target(text("productId"),ref);
        require("index.md".equals(text("entry")) && body.get("files") instanceof List<?> list && !list.isEmpty(),FILE_REJECTED);
        var files=new ArrayList<File>();
        for (var item:(List<?>)body.get("files")) {
            require(item instanceof Map,FILE_REJECTED);
            var info=(Map<?,?>)item;
            var s=db.stored(org,reference(string(info,"fileRef")));
            require(s!=null && s.product().equals(p.ref()) && s.asset().equals(ref)
                    && (s.actor()==actor || db.asset(org,ref)!=null && db.usedFile(org,p.product(),ref,s.id())),NOT_FOUND);
            require(s.digest().equals(string(info,"digest")),FILE_REJECTED);
            files.add(new File(s.ref(),string(info,"relativeName"),s.digest(),s.size(),s.volume()));
        }
        String hash=digest(files);
        batch.load(files,CHECK_PRIMARY,false,null);
        if (!batch.ready()) return Map.of();
        String id=uuid();
        updated(db.createManifest(org,actor,p.product(),ref,id,hash));
        var m=manifest(id);
        for (var f:files) updated(db.addFile(org,actor,m,f));
        updated(db.freezeManifest(org,m.id()));
        return saved(id,1,Map.of("manifestRef",id,"digest",hash));
    }
    private List<Edge> dependencies(Manifest m) {
        require(body.getOrDefault("dependencies",List.of()) instanceof List<?>,INVALID_INPUT);
        var edges=new LinkedHashSet<Edge>();
        for (var item:(List<?>)body.getOrDefault("dependencies",List.of())) {
            require(item instanceof Map,INVALID_INPUT);
            var x=(Map<?,?>) item;
            var target=asset(string(x,"assetId"),false);
            String type=string(x,"purpose");
            require(m.product()==target.productId() && !target.ref().equals(m.asset())
                    && Set.of("runtime","verification","history").contains(type),DEPENDENCY_CONFLICT);
            var rev=revision(target,number(string(x,"revision")));
            if (!type.equals("history")) content(target,rev);
            require(edges.add(new Edge(target.ref(),String.valueOf(rev.number()),type,
                    string(x,"conditionRef"),string(x,"locatorRef"))),DEPENDENCY_CONFLICT);
        }
        return List.copyOf(edges);
    }
    private void freeze(Manifest m,long n,String reason,List<Edge> edges) {
        String ref=uuid();
        String level=ReleaseLevel.level(body,n>1);
        updated(db.addRevision(org,actor,m,ref,n,reason.isBlank()?ReleaseLevel.summary(level):reason,level));
        int i=0;
        for (var e:edges) updated(db.addEdge(org,actor,m,n,++i,e));
        updated(db.freezeRevision(org,ref));
    }
    private Map<String,Object> register() {
        var m=manifest(text("sourceKey"));
        var p=access(text("productId"));
        require(p.product()==m.product() && m.actor()==actor,NOT_FOUND);
        require(db.asset(org,m.asset())==null,conflict);
        if (body.containsKey("assetId")) require(m.asset().equals(text("assetId")),conflict);
        if (body.containsKey("digest")) require(m.digest().equals(text("digest")),conflict);
        if (body.containsKey("revision")) require(text("revision").equals("1"),conflict);
        String name=text("name").strip(), category=text("category");
        require(name.length()<=180 && CATEGORY_NAMES.containsKey(category) && text("sourceNamespace").equals("local"),INVALID_INPUT);
        boolean listed=Boolean.TRUE.equals(body.get("listed"));
        if (listed) {
            require(p.editor(),NOT_FOUND);
            version(expected,p.seq());
        }
        validate(m,category);
        var edges=dependencies(m);
        if (!batch.ready()) return Map.of();
        require(db.register(org,actor,m,name,category)==1,conflict);
        freeze(m,1,"首次登记",edges);
        if (listed) listing(p,asset(m.asset(),true),true);
        return saved(m.asset(),1,Map.of("revision","1","digest",m.digest()));
    }
    private Manifest prepared(Asset a) {
        var m=manifest(text("contentRef"));
        require(m.actor()==actor && m.product()==a.productId() && m.asset().equals(a.ref()),NOT_FOUND);
        validate(m,a.category());
        return m;
    }
    private Map<String,Object> start() {
        var a=asset(scope,true);
        version(expected,a.seq());
        require(db.openDraft(org,a.ref())==null,VERSION_CHANGED);
        var base=revision(a,number(text("baseRev")));
        content(a,base);
        var m=prepared(a);
        if (!batch.ready()) return Map.of();
        String id=uuid();
        updated(db.bumpAsset(org,actor,a));
        updated(db.startDraft(org,actor,m,id,base.number()));
        updated(db.savePoint(org,actor,a,draft(id,true),base.manifest(),1));
        return saved(id,1,Map.of());
    }
    private Map<String,Object> edit() {
        var d=draft(scope,true);
        var a=asset(d.asset(),true);
        version(expected,d.seq());
        Manifest m;
        if (text("action").equals("restore")) {
            var point=db.points(org,a.productId(),a.ref(),d.id()).stream().filter(p->p.id().equals(text("pointId"))).findFirst()
                    .orElseThrow(()->new Problem(BASIS_CHANGED));
            m=manifest(point.content());
            validate(m,a.category());
        } else {
            require(text("action").equals("save") && text("reason").equals("manual"),INVALID_INPUT);
            m=prepared(a);
        }
        var previous=manifest(d.content());
        validate(previous,a.category());
        if (!batch.ready()) return Map.of();
        updated(db.savePoint(org,actor,a,d,previous.id(),d.seq()+1));
        updated(db.updateDraft(org,actor,d,m,"editing"));
        return saved(d.ref(),d.seq()+1,Map.of());
    }
    private Map<String,Object> seal() {
        var a=asset(scope,true);
        version(expected,a.seq());
        var d=draft(text("draftId"),true);
        require(d.asset().equals(scope),NOT_FOUND);
        require(d.seq()==longField("draftSeq"),VERSION_CHANGED);
        require(d.content().equals(text("manifestRef")),BASIS_CHANGED);
        var m=manifest(d.content());
        validate(m,a.category());
        if (body.containsKey("revision")) require(text("revision").equals(String.valueOf(a.latest()+1)),conflict);
        if (body.containsKey("digest")) require(m.digest().equals(text("digest")),conflict);
        require(body.get("reason") instanceof String,INVALID_INPUT);
        String reason=((String)body.get("reason")).strip();
        require(reason.length()<=500 && !reason.contains("\0"),INVALID_INPUT);
        var edges=dependencies(m);
        require(edges.equals(db.edges(org,a,d.base())),DEPENDENCY_CONFLICT);
        if (!batch.ready()) return Map.of();
        updated(db.bumpAsset(org,actor,a));
        updated(db.updateDraft(org,actor,d,m,"closed"));
        freeze(m,a.latest()+1,reason,edges);
        return saved(scope,a.seq()+1,Map.of("revision",String.valueOf(a.latest()+1),"digest",m.digest()));
    }
    private Long longField(String name) {
        require(body.get(name) instanceof Integer || body.get(name) instanceof Long,INVALID_INPUT);
        return ((Number)body.get(name)).longValue();
    }
    private Map<String,Object> locate() {
        Asset a=asset(scope,true);
        version(expected,a.seq());
        Revision r=revision(a,number(text("revision")));
        require("local".equals(text("provider")) && storage.replicated(),LOCATION_UNKNOWN);
        require(!r.backup() && r.digest().equals(text("digest")),conflict);
        batch.load(checked(a.productId(),a.ref(),r.manifest(),r.digest()),COPY,false,null);
        if (!batch.ready()) return Map.of();
        updated(db.bumpAsset(org,actor,a));
        updated(db.locate(org,actor,a,r.number(),storage.secondaryId()));
        return saved(scope,a.seq()+1,Map.of("revision",String.valueOf(r.number()),"digest",r.digest()));
    }
    private Map<String,Object> listPublic() {
        Access p=access(scope);
        Asset a=asset(text("assetId"),false);
        require(p.editor() && p.product()==a.productId(),NOT_FOUND);
        version(expected,p.seq());
        require(body.get("listed") instanceof Boolean b && b!=a.listed(),BASIS_CHANGED);
        if (!a.listed()) content(a,revision(a,a.latest()));
        if (!batch.ready()) return Map.of();
        listing(p,a,!a.listed());
        return saved(scope,p.seq()+1,Map.of());
    }
    private void listing(Access p,Asset a,boolean listed) {
        products.advance(p);
        updated(db.listing(org,actor,a,p.seq()+1,listed,tx.trace()));
    }

    private Map<String,Object> descriptor(Asset a,Access p,boolean draft,String label) {
        boolean edit=p.editor() || a.owner().equals(tx.person());
        var result=new LinkedHashMap<String,Object>();
        result.put("id",a.ref());
        result.put("name",a.name());
        result.put("seq",a.seq());
        result.put("owner",a.owner());
        result.put("category",a.category());
        result.put("revision",String.valueOf(a.latest()));
        result.put("versionLabel",label);
        result.put("productIds",List.of(a.product()));
        result.put("shared",a.listed());
        result.put("listedIn",a.listed() ? List.of(a.product()) : List.of());
        result.put("editable",edit);
        result.put("canList",p.editor());
        result.put("hasDraft",edit && draft);
        return result;
    }
    private static final Map<String,String> CATEGORY_NAMES=Map.of(
            "knowledge","业务知识与本体","model","核心业务模型与数据标准","spec","业务与接口规范","rule","Rules · 规则",
            "skill","Skills · 技能","agent","智能体角色","tool","工具与组件","test","测试与评测资产");
    private Map<String,Object> directory() {
        String filter=op.equals("searchAssets") ? text("scopeRef") : (String)body.getOrDefault("filterRef","workspace");
        String term=op.equals("searchAssets") ? text("term").strip().toLowerCase(Locale.ROOT) : "";
        var items=new ArrayList<Map<String,Object>>();
        boolean missing=false;
        for (var p:filter.equals("workspace") ? products.visible() : List.of(access(filter))) {
            var rows=db.catalog(org,p.product(),storage.secondaryId());
            for (int i=0;i<rows.size();) {
                var first=rows.get(i);
                var files=new ArrayList<File>();
                do { files.add(rows.get(i++).file()); }
                while (i<rows.size() && first.ref().equals(rows.get(i).ref()));
                Map<String,String> raw;
                try {
                    require(digest(files).equals(first.digest()),STORAGE_UNAVAILABLE);
                    raw=batch.load(files,SEARCH,first.backup(),term);
                }
                catch (Problem error) {
                    if (error.code()!=STORAGE_UNAVAILABLE && error.code()!=LOCATION_UNKNOWN) throw error;
                    missing=true;
                    continue;
                }
                if (!batch.ready()) continue;
                var a=new Asset(first.ref(),p.ref(),p.product(),first.name(),first.category(),first.owner(),
                        first.seq(),first.number(),first.listed());
                String title=a.name()+" "+a.ref()+" "+a.latest()+" "+CATEGORY_NAMES.get(a.category());
                if (term.isEmpty() || title.toLowerCase(Locale.ROOT).contains(term) || !raw.isEmpty())
                    items.add(descriptor(a,p,first.draft(),first.versionLabel()));
            }
        }
        return Map.of("items",items,"unavailable",missing);
    }
    private static Map<String,Object> entry(File f) {
        return Map.of("fileId",f.ref(),"path",f.path(),"digest",f.digest(),"size",f.size());
    }
    private Map<String,Object> draftData(Draft d) {
        var m=manifest(d.content());
        var files=checked(m.product(),m.asset(),m.id(),m.digest());
        var content=batch.load(files,CHECK_PRIMARY,false,null);
        if (!batch.ready()) return Map.of();
        var rows=files.stream().map(f->{
            var row=new LinkedHashMap<>(entry(f));
            row.put("body",content.get(f.path()));
            return row;
        }).toList();
        return Map.of("digest",m.digest(),"id",d.ref(),"assetId",d.asset(),"seq",d.seq(),"baseRev",String.valueOf(d.base()),
                "state",d.status(),"contentRef",m.ref(),"points",db.points(org,m.product(),d.asset(),d.id()),"files",rows);
    }
    private Map<String,Object> read() {
        if (op.equals("assets") || op.equals("searchAssets")) return directory();
        if (op.equals("assetDraft")) return draftData(draft(scope,true));
        boolean file=op.equals("readFile") || op.equals("fileContent");
        var a=asset(file ? text("assetId") : scope,false);
        if (op.equals("asset")) {
            var list=history(a);
            var r=revision(a,body.containsKey("revision") ? number(text("revision")) : a.latest());
            content(a,r);
            if (!batch.ready()) return Map.of();
            var d=editable(a) ? db.openDraft(org,a.ref()) : null;
            var info=descriptor(a,access(a.product()),d!=null,list.getLast().versionLabel());
            info.put("revisions",list.stream().map(x->Map.of("revision",String.valueOf(x.number()),
                    "versionLabel",x.versionLabel(),"reason",x.reason(),"author",x.author(),"created",x.created().toInstant().toString())).toList());
            info.put("listings",db.listings(org,a));
            if (d!=null && r.number()==a.latest()) info.put("draftId",d.ref());
            info.put("canCopy",storage.replicated());
            return info;
        }
        var r=revision(a,number(text("revision")));
        var files=checked(a.productId(),a.ref(),r.manifest(),r.digest());
        if (op.equals("lookupExternal")) {
            require(r.backup(),LOCATION_UNKNOWN);
            batch.load(files,CHECK_SECONDARY,true,null);
            return Map.of("id",a.ref(),"revision",text("revision"),"available",true);
        }
        var raw=batch.load(files,READ_MODE,r.backup(),null);
        if (!batch.ready()) return Map.of();
        var entry=files.stream().filter(f->f.path().equals("index.md")).findFirst().orElseThrow();
        if (file) {
            var f=files.stream().filter(x->x.ref().equals(scope)).findFirst().orElseThrow(()->new Problem(NOT_FOUND));
            if (op.equals("readFile")) return Map.of("contentRef",scope,"digest",f.digest(),"mediaType","text/plain");
            String text=raw.get(f.path());
            String offset=(String)body.getOrDefault("offset","0");
            require(offset.length()<=7,INVALID_INPUT);
            int from=offset.equals("0") ? 0 : (int)number(offset);
            require(from>=0 && from<text.length() && !Character.isLowSurrogate(text.charAt(from)),INVALID_INPUT);
            int end=Math.min(from+65536,text.length());
            if (end<text.length() && Character.isLowSurrogate(text.charAt(end))) end--;
            return end==text.length() ? Map.of("kind","text","text",text.substring(from))
                    : Map.of("kind","text","text",text.substring(from,end),"nextOffset",end);
        }
        if (op.equals("readOriginal")) return Map.of("entryRef",entry.ref(),"original",Map.of("sourceId",a.ref(),
                "revision",text("revision"),"locationRef",r.id()),"fileRefs",files.stream().map(File::ref).toList(),
                "content",raw);
        return Map.of("assetId",a.ref(),"revision",text("revision"),"digest",r.digest(),"sealed",true,
                "files",files.stream().map(AssetWorkspace::entry).toList(),"dependencies",db.edges(org,a,r.number()).stream().map(e->Map.of(
                   "assetId",e.assetId(),"revision",e.revision(),"purpose",e.purpose(),"conditionRef",e.conditionRef(),
                   "locatorRef",e.locatorRef(),"versionLabel",db.versionLabel(org,a.productId(),e.assetId(),number(e.revision())))).toList(),
                "backup",r.backup());
    }
}
