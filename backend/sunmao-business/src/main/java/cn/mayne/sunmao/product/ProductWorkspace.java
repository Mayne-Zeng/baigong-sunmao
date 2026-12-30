package cn.mayne.sunmao.product;

import java.util.*;
import cn.mayne.sunmao.asset.AssetStorage;
import cn.mayne.sunmao.asset.PersonalLibrary;
import cn.mayne.sunmao.asset.AssetWorkspace;
import cn.mayne.sunmao.asset.AssetWorkspace.Access;
import java.util.function.Supplier;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.core.type.TypeReference;
import cn.mayne.sunmao.identity.IdentityService.Request;
import cn.mayne.sunmao.identity.WorkspaceDomain;
import cn.mayne.sunmao.identity.WorkspaceTransaction;
import cn.mayne.sunmao.problem.Problem;

import static cn.mayne.sunmao.identity.WorkspaceTransaction.*;
import static cn.mayne.sunmao.product.ProductCode.*;
import static cn.mayne.sunmao.product.ProductMapper.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

/** Use cases share one scope check for reads, writes and command reconciliation. */
public final class ProductWorkspace implements WorkspaceDomain {
    private static final Set<String> READ = Set.of("intakes","readIntake","products","product","productMembers",
            "edition","release","manifest");
    private static final Set<String> WRITE = Set.of("startIntake","editIntake","createProduct","editProduct",
            "setMember","leaveProduct","handover","createEdition","maintainProduct");
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final AssetStorage storage;
    public ProductWorkspace(AssetStorage storage) { this.storage=storage; }
    public boolean personalLibrary() { return storage.enabled(); }
    public boolean deferred(Request request) { return AssetWorkspace.handles(request) || PersonalLibrary.handles(request); }
    public Deferred prepare(WorkspaceTransaction tx,Request request) {
        var batch=storage.new Batch();
        executeAsset(tx,batch,request);
        return new Deferred() {
            public void run() { batch.run(); }
            public Map<String,Object> finish(WorkspaceTransaction current) {
                var result=executeAsset(current,batch,request);
                batch.confirmWrites();
                return result;
            }
        };
    }
    private Map<String,Object> executeAsset(WorkspaceTransaction tx,AssetStorage.Batch batch,Request request) {
        var db=tx.mapper(ProductMapper.class);
        if (PersonalLibrary.handles(request)) return new PersonalLibrary(tx,db,storage,batch,request).execute();
        var work=new Work(tx);
        var products=new AssetWorkspace.Products() {
            private Access permission(Product p) {
                if (p.held() || !work.editor(p) && !p.role().equals("member")) return null;
                return new Access(p.id(),p.ref(),p.seq(),work.editor(p));
            }
            public Access access(String ref) {
                var p=work.product(ref);
                if (p.held() && (p.ownerId()==tx.actor() || !p.role().equals("none"))) throw new Problem(HOLD_REQUIRED);
                return permission(p);
            }
            public List<Access> visible() {
                return db.products(tx.org(),tx.actor()).stream().map(this::permission).filter(Objects::nonNull).toList();
            }
            public void advance(Access p) {
                Product current=work.product(p.ref());
                work.authorize(current,false);
                require(current.seq()==p.seq(),VERSION_CHANGED);
                updated(db.touch(tx.org(),tx.actor(),current));
            }
        };
        return new AssetWorkspace(tx,db,products,storage,batch,request,SOURCE_CONFLICT).execute();
    }

    public Class<?> mapper() { return ProductMapper.class; }
    public boolean handles(Request request) {
        return READ.contains(request.op()) || WRITE.contains(request.op())
                || request.op().equals("commandResult") && request.body().get("operationId") instanceof String op
                    && WRITE.contains(op);
    }
    public boolean removable(WorkspaceTransaction tx, long user) {
        var db=tx.mapper(ProductMapper.class);
        return !db.outstanding(tx.org(),user) && !db.hasPersonalAssets(tx.org(),user);
    }
    public Map<String,String> accessStamp(WorkspaceTransaction tx) {
        var grants = new TreeMap<String,String>();
        for (var access : tx.mapper(ProductMapper.class).access(tx.org(), tx.actor()))
            grants.put(access.ref(), access.held() ? "held" : access.role());
        return grants;
    }
    public Map<String,Object> execute(WorkspaceTransaction tx, Request request) {
        return new Work(tx).execute(request);
    }
    public void resolve(WorkspaceTransaction tx, String operation, String scope, String reviewRef) {
        new Work(tx).resolve(operation, scope, reviewRef);
    }

    private static String text(Map<?,?> data, String key) {
        require(data.get(key) instanceof String value && !value.isBlank() && !value.contains("\0"), INVALID_INPUT);
        return ((String)data.get(key)).strip();
    }
    private static String optional(Map<?,?> data, String key, int length) {
        if (!data.containsKey(key)) return "";
        require(data.get(key) instanceof String s && s.length() <= length && !s.contains("\0"), INVALID_INPUT);
        return ((String)data.get(key)).strip();
    }
    private static String uuid() { return UUID.randomUUID().toString(); }
    private static String question(String statement) {
        if (!statement.contains("人") || !(statement.contains("群") || statement.contains("成员")))
            return "这项要求适用于哪些业务场景，有哪些例外？";
        if (statement.contains("主号") || statement.contains("群主"))
            return "成员退出后，名额从什么时候起可以再用？";
        return "人数上限是否包含主号（群主）？副号如何计数？";
    }
    private static Map<String,Object> intake(Intake n, String person) {
        require(n != null, NOT_FOUND);
        return Map.of("id", n.id(), "seq", n.seq(), "owner", person, "statement", n.statement(),
                "state", "个人稿", "question", question(n.statement()),
                "createdAt", n.createdAt().toInstant().toString(), "updatedAt", n.updatedAt().toInstant().toString());
    }

    private final class Work {
        private final WorkspaceTransaction tx;
        private final ProductMapper db;
        private final long org;
        private final long user;
        private final boolean creator;
        private Map<String,Object> body;
        private String op;
        private String scope;
        private String key;
        private String hash;
        private String expected;

        Work(WorkspaceTransaction tx) {
            this.tx = tx;
            this.org = tx.org();
            this.user = tx.actor();
            this.db = tx.mapper(ProductMapper.class);
            this.creator = tx.canCreate();
        }

        private Product product(String ref) {
            Product p = db.product(org,user,reference(ref));
            require(p != null, NOT_FOUND);
            return p;
        }
        private boolean owner(Product p) { return p.ownerId() == user && creator && !p.held(); }
        private boolean editor(Product p) { return owner(p) || !p.held() && p.role().equals("editor"); }
        private void authorize(Product p, boolean ownerOnly) {
            if (p.held() && (p.ownerId() == user || !p.role().equals("none"))) throw new Problem(HOLD_REQUIRED);
            require(ownerOnly ? owner(p) : editor(p), NOT_FOUND);
            tx.authority(owner(p) ? "product.owner" : "product.editor");
        }

        Map<String,Object> execute(Request request) {
            body = request.body();
            boolean lookup = request.op().equals("commandResult");
            if (lookup) require(body.keySet().equals(Set.of("operationId","scope","key")), INVALID_INPUT);
            op = lookup ? text(body,"operationId") : request.op();
            boolean collection = Set.of("intakes","products","startIntake","createProduct").contains(op);
            scope = collection ? "collection."+op : reference(lookup ? text(body,"scope") : request.target());
            if (lookup) require(scope.equals(body.get("scope")), INVALID_INPUT);
            tx.target(scope);
            if (READ.contains(op)) return read();
            key = lookup ? text(body,"key") : request.key();
            expected = request.version();
            boolean relinquish = op.equals("handover") || op.equals("leaveProduct");
            if (!lookup || !relinquish) checkAccess();
            var prior = tx.original(op,scope,key);
            if (lookup) {
                if (prior == null) return Map.of("state","unknown","operationId",op,"traceId",tx.trace());
                return Map.of("state","committed","operationId",op,"traceId",prior.trace(),"result",prior.result());
            }
            hash = fingerprint(JSON.writeValueAsString(List.of(op,scope,expected == null ? "" : expected,new TreeMap<>(body))));
            if (prior != null) {
                require(hash.equals(prior.fingerprint()), KEY_CONFLICT);
                return prior.result();
            }
            return switch (op) {
                case "startIntake","editIntake" -> saveNote();
                case "createProduct" -> create();
                case "maintainProduct" -> maintain(draft(scope));
                default -> update(product(scope));
            };
        }

        private void checkAccess() {
            switch (op) {
                case "startIntake" -> { }
                case "editIntake" -> require(db.note(org,user,scope) != null, NOT_FOUND);
                case "createProduct" -> require(creator, ACCESS_DENIED);
                case "maintainProduct" -> draft(scope);
                case "leaveProduct" -> {
                    var p = product(scope);
                    require(!p.role().equals("none") && p.ownerId()!=user, NOT_FOUND);
                    require(!p.held(), HOLD_REQUIRED);
                }
                default -> authorize(product(scope), op.equals("handover") || op.equals("setMember"));
            }
        }
        private Edition draft(String ref) {
            Edition e = db.edition(org,ref);
            require(e != null && e.status().equals("editing"), NOT_FOUND);
            authorize(product(e.productRef()),false);
            return e;
        }
        private Map<String,Object> read() {
            return switch (op) {
                case "intakes" -> Map.of("items",db.notes(org,user).stream().map(n -> intake(n,tx.person())).toList());
                case "readIntake" -> readIntake();
                case "products" -> Map.of("items",db.products(org,user).stream().map(this::summary).toList());
                case "product" -> summary(product(scope));
                case "productMembers" -> people(product(scope));
                case "edition" -> content(draft(scope));
                case "release","manifest" -> {
                    Edition e = db.edition(org,scope);
                    require(e != null && !e.status().equals("editing"), NOT_FOUND);
                    if (op.equals("manifest")) yield content(e);
                    yield Map.of("productId",e.productRef(),"releaseId",e.ref(),"draftId",e.ref(),
                            "version",e.label(),"manifestRef",e.ref(),"accepting",e.accepting(),"supportEpoch",e.supportEpoch());
                }
                default -> throw new Problem(NOT_FOUND);
            };
        }
        private Map<String,Object> readIntake() {
            var note = intake(db.note(org,user,scope),tx.person());
            var links = db.intakeLinks(org,user,scope);
            // An inherited link can outlive a role grant. Use the same draft visibility as the product list.
            var editable = new HashSet<String>();
            if (links.stream().anyMatch(IntakeLink::editing))
                for (Product p : db.products(org,user)) if (editor(p)) editable.add(p.ref());
            var visible = links.stream().filter(l -> !l.editing() || editable.contains(l.productId())).toList();
            if (visible.isEmpty()) return note;
            var detail = new LinkedHashMap<>(note);
            detail.put("links",visible);
            return detail;
        }
        private Map<String,Object> summary(Product p) {
            var item = new LinkedHashMap<String,Object>();
            item.put("id",p.ref()); item.put("name",p.name()); item.put("scope",p.scope());
            item.put("mode",p.mode()); item.put("owner",p.owner()); item.put("ownerRef",p.ownerRef());
            item.put("team",p.team()); item.put("department",p.department()); item.put("lead",p.lead());
            item.put("seq",p.seq()); item.put("canEdit",editor(p)); item.put("canManage",owner(p));
            item.put("membership",p.held() ? "none" : p.role());
            var drafts = new ArrayList<Map<String,Object>>();
            var releases = new ArrayList<Map<String,Object>>();
            for (var e : db.versions(org,p.id(),editor(p))) {
                if (e.status().equals("editing")) {
                    drafts.add(Map.of("id",e.ref(),"seq",e.seq(),"label",e.label(),"state","editing"));
                } else {
                    var info = JSON.readValue(e.snapshot(),new TypeReference<Map<String,Object>>() {});
                    releases.add(Map.of("id",e.ref(),"label",e.label(),"state",e.status(),
                            "info",info,"accepting",e.accepting(),"capabilities",
                            db.definitions(org,e).stream().map(Definition::capabilityId).toList()));
                }
            }
            item.put("assetsEnabled",storage.enabled() && (editor(p) || !p.held() && p.role().equals("member")));
            item.put("drafts",drafts); item.put("releases",releases);
            return item;
        }
        private Map<String,Object> people(Product p) {
            authorize(p,true);
            var roles = new HashMap<Long,String>();
            for (Member member : db.members(org,p.id())) roles.put(member.user(),member.role());
            var candidates = tx.people().stream()
                    .filter(a -> a.id()!=p.ownerId() && (a.active() || roles.containsKey(a.id()))).toList();
            var names = new HashMap<String,Integer>();
            for (var a : candidates) names.merge(a.name(),1,Integer::sum);
            var list = candidates.stream()
                    .map(a -> Map.of("id",a.ref(),"name",names.get(a.name())>1 ? a.name()+" ("+a.login()+")" : a.name(),
                            "active",a.active(),"eligible",a.owns() && !a.samePerson(),
                            "role",roles.getOrDefault(a.id(),"none"))).toList();
            return Map.of("items",list,"transfers",db.transfers(org,p.id()),"seq",p.seq());
        }
        private Map<String,Object> content(Edition e) {
            var result = new LinkedHashMap<String,Object>();
            result.put("id",e.ref()); result.put("productId",e.productRef());
            result.put("version",e.label()); result.put("seq",e.seq());
            result.put("state",e.status().equals("editing") ? "editing" : "published");
            if (e.parent()!=null) result.put("parentRelease",e.parent());
            result.put("manifestRef",e.ref());
            if (e.status().equals("editing")) {
                Product product = product(e.productRef());
                result.put("owner",product.ownerRef());
                result.put("mode",product.mode());
            }
            var personal = new HashSet<>(db.sources(org,e));
            result.put("definitions",db.definitions(org,e).stream().map(d -> Map.of(
                    "id",d.id(),"capabilityId",d.capabilityId(),"name",d.name(),"domain",d.domain(),
                    "statement",d.statement(),"requirement",d.requirement(),"variation",d.variation(),
                    "sources",personal.contains(d.capabilityId()) && d.source().equals("手动录入")
                            ? List.of(d.source(),"个人想法") : List.of(d.source()),"question",question(d.statement()+d.requirement()))).toList());
            return result;
        }

        private Map<String,Object> finish(String id, long seq, String change) {
            return tx.finish(key,hash,id,seq,change);
        }
        private Map<String,Object> saveNote() {
            require(body.size()==1,INVALID_INPUT);
            // Markdown indentation and trailing spaces are significant. Validate without trimming.
            require(body.get("statement") instanceof String s && !s.isBlank() && !s.contains("\0"), INVALID_INPUT);
            String statement = (String)body.get("statement");
            if (op.equals("startIntake")) {
                String ref = uuid();
                updated(db.start(org,user,ref,statement));
                return finish(ref,1,"0/1");
            }
            Intake n = db.note(org,user,scope);
            version(expected,n.seq());
            updated(db.edit(org,user,scope,n.seq(),statement));
            return finish(scope,n.seq()+1,n.seq()+"/"+(n.seq()+1));
        }
        private Profile profile(long except) {
            var allowed = Set.of("name","scope","mode","department","team","lead","version","productId","confirmMode");
            require(allowed.containsAll(body.keySet()),INVALID_INPUT);
            require(except == 0 || !body.containsKey("productId") && !body.containsKey("version"),INVALID_INPUT);
            String name = text(body,"name"), area = text(body,"scope");
            String mode = body.containsKey("mode") ? text(body,"mode") : "whole";
            require(name.length()<=100 && area.length()<=2000 && Set.of("whole","core","interface").contains(mode),INVALID_INPUT);
            require(!db.overlaps(org,except,name,area),OVERLAP);
            return new Profile(name,area,mode,optional(body,"department",100),optional(body,"team",100),optional(body,"lead",100));
        }
        private String label() {
            String label = body.containsKey("version") ? text(body,"version") : "V1.0.0";
            require(label.length()<=160 && label.matches("V[0-9]+[.][0-9]+([.][0-9]+)?"),INVALID_INPUT);
            return label;
        }
        private Map<String,Object> create() {
            String id = body.containsKey("productId") ? reference(text(body,"productId")) : uuid();
            require(db.create(org,user,id,profile(0))==1,DUPLICATE);
            var p = product(id);
            require(db.addEdition(org,p.id(),uuid(),label(),null,user)!=null,DUPLICATE);
            var saved = finish(id,1,"0/1");
            tx.advance();
            return saved;
        }
        private Map<String,Object> update(Product p) {
            version(expected,p.seq());
            if (op.equals("createEdition")) return inherit(p);
            if (op.equals("editProduct")) {
                Profile v = profile(p.id());
                if (!p.mode().equals(v.mode()))
                    require(Boolean.TRUE.equals(body.get("confirmMode")) &&
                            db.versions(org,p.id(),false).isEmpty(), BASIS_CHANGED);
                updated(db.profile(org,user,p,v));
                return finish(scope,p.seq()+1,p.seq()+"/"+(p.seq()+1));
            }
            return participants(p);
        }
        private Map<String,Object> inherit(Product p) {
            String label = label();
            String ref = uuid();
            String parent = optional(body,"parent",160);
            var versions = db.versions(org,p.id(),true);
            Edition base = null;
            if (parent.isEmpty()) {
                require(versions.stream().noneMatch(v -> !v.status().equals("editing")),PARENT_INVALID);
                require(versions.isEmpty(),DUPLICATE);
            } else {
                base = versions.stream().filter(e -> e.ref().equals(parent) && e.status().equals("current")
                        && e.accepting()).findFirst().orElseThrow(() -> new Problem(PARENT_INVALID));
            }
            Long id = db.addEdition(org,p.id(),ref,label,base==null ? null : base.id(),user);
            require(id!=null,DUPLICATE);
            if (base!=null) {
                for (var d : db.definitions(org,base)) {
                    updated(db.define(org,p.id(),id,new Definition(uuid(),d.capabilityId(),d.domain(),d.name(),
                            d.statement(),d.requirement(),d.variation(),d.source(),1),user));
                }
            }
            if (base!=null) db.inheritSources(org,user,base,id);
            updated(db.touch(org,user,p));
            return finish(ref,1,p.seq()+"/"+(p.seq()+1));
        }

        private String role(Product p, long target) {
            return db.members(org,p.id()).stream().filter(m -> m.user()==target)
                    .map(Member::role).findFirst().orElse("none");
        }
        private void eligible(Product p, Person next) {
            require(next.owns() && !next.ref().equals(p.ownerRef()) &&
                    !tx.samePerson(p.ownerRef(),next.ref()), RESPONSIBILITY_GAP);
        }
        private void handover(Product p, Person next, String basis) {
            if (!role(p,next.id()).equals("none"))
                updated(db.assign(org,p.id(),next.id(),"none",user));
            updated(db.transfer(org,user,p,next.id()));
            updated(db.recordTransfer(org,user,p,next.id(),basis));
        }
        private void assign(Product p, Person target, String role) {
            updated(db.assign(org,p.id(),target.id(),role,user));
            updated(db.touch(org,user,p));
        }
        private Map<String,Object> participants(Product p) {
            boolean transfer = op.equals("handover");
            boolean leave = op.equals("leaveProduct");
            var next = tx.account(leave ? tx.person() : text(body,"person"));
            String role = transfer ? "owner" : leave ? "none" : text(body,"role");
            String prior = role(p,next.id());
            String basis = transfer ? text(body,"basis") : "";
            if (transfer) eligible(p,next);
            else {
                require(Set.of("member","editor","none").contains(role),INVALID_INPUT);
                require(next.id()!=p.ownerId() && !prior.equals(role) && (next.active() || role.equals("none")), BASIS_CHANGED);
            }
            boolean narrowing = transfer || role.equals("none") || prior.equals("editor");
            require(!narrowing || Boolean.TRUE.equals(body.get("confirmed")),BASIS_CHANGED);
            Supplier<Map<String,Object>> change = () -> {
                if (transfer) handover(p,next,basis);
                else assign(p,next,role);
                return finish(scope,p.seq()+1,p.seq()+"/"+(p.seq()+1)+" "+next.ref()+" "+prior+"/"+role);
            };
            if (narrowing) return tx.restrict(String.join("/",scope,p.ownerRef(),next.ref(),Long.toString(p.seq()),role),change);
            var result = change.get();
            tx.advance();
            return result;
        }
        void resolve(String operation, String held, String review) {
            String[] parts = held.split("/",-1);
            require(parts.length==5 && Set.of("handover","setMember","leaveProduct").contains(operation),BASIS_CHANGED);
            Product p = product(parts[0]);
            require(p.held() && p.ownerRef().equals(parts[1]) && Long.toString(p.seq()).equals(parts[3]),BASIS_CHANGED);
            Person next = tx.account(parts[2]);
            require(!next.samePerson() && !tx.account(p.ownerRef()).samePerson(),ACCESS_DENIED);
            if (operation.equals("handover")) {
                require(parts[4].equals("owner"),BASIS_CHANGED);
                eligible(p,next);
                handover(p,next,"离线核实 · "+review);
            } else {
                String prior = role(p,next.id());
                require(!prior.equals("none") && (parts[4].equals("none") ||
                        prior.equals("editor") && parts[4].equals("member")),BASIS_CHANGED);
                assign(p,next,parts[4]);
            }
        }

        private Map<String,Object> maintain(Edition e) {
            require(e.productRef().equals(text(body,"productId")),NOT_FOUND);
            version(expected,e.seq());
            Product p = product(e.productRef());
            require(body.get("productSeq") instanceof Number n && n.longValue()==p.seq()
                    && (n instanceof Integer || n instanceof Long),VERSION_CHANGED);
            String action = text(body,"action");
            var definitions = new ArrayList<>(db.definitions(org,e));
            if (action.equals("import")) {
                require(body.get("rows") instanceof List<?> rows && !rows.isEmpty(),INVALID_INPUT);
                var accepted = new HashSet<String>();
                for (var row : (List<?>)body.get("rows")) {
                    require(row instanceof Map<?,?>,INVALID_INPUT);
                    add(e,definitions,(Map<?,?>)row,accepted);
                }
            } else {
                String cap = reference(text(body,"cap"));
                var current = definitions.stream().filter(d -> d.capabilityId().equals(cap))
                        .findFirst().orElseThrow(() -> new Problem(NOT_FOUND));
                if (action.equals("retire")) {
                    require(Boolean.TRUE.equals(body.get("confirmed")),BASIS_CHANGED);
                    updated(db.remove(org,e,current));
                } else {
                    require(action.equals("define"),INVALID_INPUT);
                    String name = text(body,"name"), domain = text(body,"domain");
                    require(name.length()<=120 && domain.length()<=80,INVALID_INPUT);
                    require(definitions.stream().noneMatch(d -> d!=current && d.name().equals(name)),DUPLICATE);
                    updated(db.revise(org,e,new Definition(current.id(),cap,domain,name,text(body,"statement"),
                            optional(body,"requirement",Integer.MAX_VALUE),optional(body,"variation",Integer.MAX_VALUE),
                            current.source(),current.seq()),user));
                }
            }
            updated(db.touchEdition(org,user,e));
            updated(db.touch(org,user,p));
            return finish(scope,e.seq()+1,action+" "+e.seq()+"/"+(e.seq()+1));
        }
        private void add(Edition e, List<Definition> definitions, Map<?,?> row, Set<String> accepted) {
            String statement = text(row,"statement");
            String name = optional(row,"name",120);
            String domain = optional(row,"domain",80);
            String target = optional(row,"target",36);
            String title = name.isEmpty() ? statement.substring(0,statement.offsetByCodePoints(0,
                    Math.min(36,statement.codePointCount(0,statement.length())))) : name;
            boolean fromNote = row.containsKey("intakeId");
            String capability;
            if (!target.isEmpty()) {
                var prior = definitions.stream().filter(d -> d.capabilityId().equals(target))
                        .findFirst().orElseThrow(() -> new Problem(NOT_FOUND));
                require(!prior.statement().equals(statement) &&
                        !Arrays.asList(prior.statement().split("\n")).contains(statement), DUPLICATE);
                var merged = new Definition(prior.id(),prior.capabilityId(),prior.domain(),prior.name(),
                        prior.statement()+"\n"+statement,prior.requirement(),prior.variation(),fromNote ? prior.source() : "手动录入",prior.seq());
                updated(db.revise(org,e,merged,user));
                definitions.set(definitions.indexOf(prior),new Definition(merged.id(),merged.capabilityId(),
                        merged.domain(),merged.name(),merged.statement(),merged.requirement(),merged.variation(),
                        merged.source(),merged.seq()+1));
                capability = prior.capabilityId();
            } else {
                // A display name never authorizes an implicit merge, including generated short titles.
                require(definitions.stream().noneMatch(d -> d.name().equals(title)), DUPLICATE);
                capability = uuid();
                var next = new Definition(uuid(),capability,domain.isEmpty() ? "未分组" : domain,title,statement,
                        "","",fromNote ? "个人想法" : "手动录入",1);
                updated(db.allocate(org,e.product(),capability,user));
                updated(db.define(org,e.product(),e.id(),next,user));
                definitions.add(next);
            }
            if (fromNote) {
                var note = db.note(org,user,reference(text(row,"intakeId")));
                require(note!=null,NOT_FOUND);
                require(row.get("intakeSeq") instanceof Number n && (n instanceof Integer || n instanceof Long)
                        && n.longValue()==note.seq(),BASIS_CHANGED);
                require(db.useIntake(org,user,e,capability,note.id(),note.seq(),!accepted.add(note.id()))==1,DUPLICATE);
            }
        }
    }
}
