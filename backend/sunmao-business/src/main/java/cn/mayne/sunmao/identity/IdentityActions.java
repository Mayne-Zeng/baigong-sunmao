package cn.mayne.sunmao.identity;

import cn.mayne.sunmao.problem.Problem;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Supplier;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.core.type.TypeReference;

import static cn.mayne.sunmao.identity.IdentityMapper.*;
import static cn.mayne.sunmao.identity.Inputs.*;
import static cn.mayne.sunmao.identity.IdentityCode.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

final class IdentityActions {
    static final Set<String> ROLES = Set.of("admin", "member", "project", "product");
    private static final Set<String> COMMANDS = Set.of("setPolicy", "grantRole", "restrict");
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final IdentityStore.Tx tx;
    private final IdentityMapper db;
    private final long org;
    private final long actor;
    private final boolean admin;
    private final IdentityService.Request request;
    private final Inputs body;
    private final String op;
    private final String scope;
    private String fingerprint;

    IdentityActions(IdentityStore.Tx tx, IdentityService.Request request) {
        this.tx = tx;
        this.request = request;
        this.body = new Inputs(request.body());
        this.op = request.op();
        this.org = tx.org;
        this.db = tx.db;
        this.actor = tx.actor.id();
        this.admin = tx.admin();
        this.scope = request.target() == null ? "collection." + op : ref(request.target());
        tx.target = scope;
    }

    Map<String,Object> run(String hash) {
        switch (op) {
            case "context": {
                var current = person(tx.actor);
                current.put("personalLibrary",tx.domain()!=null && tx.domain().personalLibrary());
                if (tx.domain() != null)
                    current.put("accessStamp", tx.domain().accessStamp(new WorkspaceTransaction(tx)));
                return Map.of("actor", current, "presetEnabled", db.policy(org).enabled());
            }
            case "work": return work();
            case "account":
                require(admin || scope.equals(tx.actor.ref()), NOT_FOUND);
                return account(find(scope));
            case "audit": return event();
            default: require(admin, ACCESS_DENIED);
        }
        if (op.equals("commandResult")) return lookup();
        if (op.equals("policy")) return policy();
        if (COMMANDS.contains(op)) {
            String key = id(request.key());
            var original = db.original(org, actor, op, scope, key);
            fingerprint = digest(JSON.writeValueAsString(List.of(op, scope,
                    request.version() == null ? "" : request.version(), new TreeMap<>(request.body()))));
            if (original != null) {
                require(fingerprint.equals(original.fingerprint()), KEY_CONFLICT);
                return thaw(original);
            }
        }
        return switch (op) {
            case "decide" -> decide();
            case "createAccount" -> create(hash);
            case "manageAccount", "editAccount", "deleteAccount" -> manage(hash);
            case "grantRole" -> request.body().containsKey("systemRole") ? replaceRoles() : grant();
            case "restrict" -> withdraw();
            case "setPolicy" -> changePolicy();
            case "workspaceConfig" -> configure();
            default -> throw new Problem(NOT_FOUND);
        };
    }

    private Map<String,Object> lookup() {
        body.only("operationId", "scope", "key");
        String operation = body.text("operationId");
        String target = body.text("scope");
        require(COMMANDS.contains(operation), INVALID_INPUT);
        if (operation.equals("grantRole")) ref(target);
        else require(target.equals("collection." + operation), INVALID_INPUT);
        Receipt r = db.original(org, actor, operation, target, id(body.text("key")));
        if (r == null) return Map.of("state", "unknown", "operationId", operation, "traceId", tx.trace);
        return Map.of("state", "committed", "operationId", operation, "traceId", r.trace(), "result", thaw(r));
    }

    private Map<String,Object> thaw(Receipt receipt) {
        return JSON.readValue(receipt.body(), new TypeReference<Map<String,Object>>() {});
    }

    private Map<String,Object> finish(Map<String,Object> result, String resource, long before, long after) {
        return finish(result, resource, before + "/" + after);
    }

    private Map<String,Object> finish(Map<String,Object> result, String resource, String change) {
        String event = tx.audit(resource, change);
        if (fingerprint != null) {
            db.receipt(org, actor, op, scope, request.key(), fingerprint, JSON.writeValueAsString(result), event);
        }
        return result;
    }

    private Map<String,Object> result(String id, String state, long seq) {
        return Map.of("id", id, "seq", seq, "state", state, "traceId", tx.trace);
    }

    private Account find(String target) {
        Account a = db.account(org, ref(target));
        require(a != null, NOT_FOUND);
        return a;
    }

    private static final List<String> BUSINESS = List.of("product", "project");

    private static List<String> business(List<Grant> grants) {
        return BUSINESS.stream().filter(role -> grants.stream().anyMatch(g -> g.role().equals(role))).toList();
    }

    private Map<String,Object> account(Account a) {
        return Map.of("id", a.ref(), "seq", a.seq(), "displayName", a.name(), "enabled", a.enabled(),
                "mustChange", a.change());
    }

    private Map<String,Object> person(Account a) {
        var result = new LinkedHashMap<>(account(a));
        var grants = tx.grants(a);
        boolean manager = grants.stream().anyMatch(g -> g.role().equals("admin"));
        result.put("loginName", a.login());
        result.put("samePerson", a.owner().equals(tx.actor.owner()));
        result.put("source", "personal");
        result.put("kind", a.kind());
        result.put("role", manager ? "admin" : "member");
        result.put("businessRoles", business(grants));
        result.put("admin", manager);
        result.put("roleHeld", tx.roleHeld(a));
        result.put("held", db.held(org, a.ref()));
        result.put("writer", false); // Object-level product access needs a separate owner check.
        return result;
    }

    private Map<String,Object> work() {
        var w = db.workspace(org);
        var p = db.policy(org);
        List<Account> visible = admin ? db.accounts(org) : List.of(tx.actor);
        var names = new LinkedHashMap<String,String>();
        for (Account a : visible) names.putIfAbsent(a.owner(), a.name());
        var people = visible.stream().map(a -> {
            var row = person(a);
            row.put("personName", names.get(a.owner()));
            return row;
        }).toList();
        return Map.of("seq", w.seq(), "config", Map.of("name", w.name(), "announcement", w.announcement(),
                        "sessionMinutes", w.minutes()), "policyVersion", p.seq(), "presetEnabled", p.enabled(), "policyHeld", db.held(org, "policy"),
                "people", people,
                "log", events(admin), "personalLog", admin ? events(false) : List.of());
    }

    private List<Map<String,String>> events(boolean all) {
        // Apply the actor predicate in SQL before limiting the feed to the latest 200.
        return db.events(org, actor, all, true, null, false).stream().map(e ->
                Map.of("when", e.time(), "actor", e.actor() == null ? "" : e.actor(), "key", e.key(),
                        "op", e.op(), "target", e.target(), "result", e.result())).toList();
    }

    private Map<String,Object> event() {
        body.only("auditId");
        String key = body.text("auditId");
        require(key.startsWith("s-") || key.startsWith("f-"), NOT_FOUND);
        var events = db.events(org, actor, admin, false, ref(key.substring(2)), key.startsWith("s-"));
        require(events.size() == 1, NOT_FOUND);
        var e = events.getFirst();
        String label = String.join(" · ", e.op(), e.target(), e.change(), e.authority(), e.time(), e.trace());
        return Map.of("id", key, "label", label, "state", e.result().equals("成功") ? "success" : e.result());
    }

    private Map<String,Object> policy() {
        var p = db.policy(org);
        return Map.of("presetEnabled", p.enabled(), "seq", p.seq());
    }

    // References are recorded under the current administrator, never accepted as proof by themselves.
    private Map<String,Object> decide() {
        body.only("target", "purpose", "scope", "reason", "seq");
        String target = body.text("target");
        String purpose = id(body.text("purpose"));
        String area = id(body.text("scope"));
        long seq = body.number("seq");
        if (target.equals("policy")) {
            require(Set.of("open", "close").contains(purpose), INVALID_INPUT);
            require(db.policy(org).seq() == seq, VERSION_CHANGED);
        } else {
            Account account = find(target);
            require(account.seq() == seq, VERSION_CHANGED);
            require(account.id() != actor, ACCESS_DENIED);
            require(ROLES.contains(purpose) || Set.of("enable","disable","reset","remove")
                    .contains(purpose) || purpose.startsWith("revoke-"), INVALID_INPUT);
        }
        require(area.equals("workspace"), INVALID_INPUT);
        String id = uuid();
        tx.target = target;
        db.decide(org, id, actor, target, purpose, area, seq, body.text("reason"));
        tx.audit(id, purpose + "/" + area + "/" + seq);
        return Map.of("ref", id);
    }

    private Decision approved(String field, String target, String purpose, String area, long seq) {
        Decision d = db.decision(org, ref(body.text(field)));
        require(d != null && d.actor() == actor && d.target().equals(target) && d.scope().equals(area)
                && d.version() == seq && d.purpose().equals(purpose) && d.status().equals("pending"), BASIS_CHANGED);
        tx.authority += "/" + d.purpose() + "/" + d.ref();
        return d;
    }

    private void use(Decision d) { one(db.transition(org, d, "active", actor)); }

    private Map<String,Object> create(String hash) {
        body.only("loginName", "displayName", "ownerRef", "kind", "initialPassword");
        String kind = body.text("kind");
        require(Set.of("personal", "preset").contains(kind), INVALID_INPUT);
        String target = uuid();
        String name = body.text("displayName");
        require(name.length() <= 48, DISPLAY_NAME_INVALID);
        String source = body.text("ownerRef");
        String owner;
        if (source.equals("new")) {
            owner = uuid();
        } else {
            Account linked = find(source);
            require(tx.usable(linked) && !tx.roleHeld(linked), BASIS_CHANGED);
            owner = linked.owner();
        }
        Long user = db.create(org, target, body.login(true), name, kind, owner, hash, actor);
        require(user != null, DUPLICATE);
        tx.target = target;
        var result = finish(account(find(target)), target, 0, 1);
        tx.advance(target);
        return result;
    }

    private Account target() {
        Account a = find(scope);
        match(request.version(), a.seq());
        require(!db.held(org, scope), HOLD_REQUIRED);
        return a;
    }

    private Map<String,Object> manage(String hash) {
        Account a = target();
        if (op.equals("editAccount")) {
            body.only("displayName");
            String name = body.text("displayName");
            require(name.length() <= 48, DISPLAY_NAME_INVALID);
            one(db.touch(org, a, actor, name));
            return finish(account(find(scope)), scope, a.seq(), a.seq()+1);
        }
        require(a.id() != actor && !a.owner().equals(tx.actor.owner()), ACCESS_DENIED);
        boolean remove = op.equals("deleteAccount");
        String action = remove ? "remove" : body.text("action");
        if (remove) {
            body.only("approvalRef", "confirmed");
            require(!tx.roleHeld(a), HOLD_REQUIRED);
            require(body.flag("confirmed") && !a.enabled()
                    && (tx.domain() == null || tx.domain().removable(new WorkspaceTransaction(tx), a.id()))
                    && tx.grants(a).stream().allMatch(g -> g.role().equals("member")), ACCOUNT_REMOVAL_BLOCKED);
        } else if (action.equals("reset")) {
            body.only("action","ownerRef","approvalRef","initialPassword");
            require(scope.equals(body.text("ownerRef")), BASIS_CHANGED);
        } else {
            body.only("action","approvalRef");
            require(action.equals("disable") || action.equals("enable"), INVALID_INPUT);
            require(action.equals(a.enabled() ? "disable" : "enable"), ACCOUNT_STATE_UNCHANGED);
        }
        var d = approved("approvalRef", scope, action, "workspace", a.seq());
        Supplier<Map<String,Object>> write = () -> {
            use(d);
            if (action.equals("reset")) one(db.password(org, a, actor, hash, true));
            else one(db.status(org, a, actor, action.equals("enable"), remove));
            db.end(org, a.id(), actor, "", true);
            var response = remove ? result(scope, "removed", a.seq()+1) : account(find(scope));
            return finish(response, scope, a.seq(), a.seq()+1);
        };
        if (!action.equals("enable")) return tx.restrict(scope, write);
        var response = write.get();
        tx.advance(scope);
        return response;
    }

    private Map<String,Object> changePolicy() {
        body.only("decisionRef","presetEnabled");
        var p = db.policy(org);
        match(request.version(), p.seq());
        require(!db.held(org,"policy"), HOLD_REQUIRED);
        boolean enabled = body.flag("presetEnabled");
        require(enabled != p.enabled(), POLICY_UNCHANGED);
        var d = approved("decisionRef", "policy", enabled ? "open" : "close", "workspace", p.seq());
        Supplier<Map<String,Object>> write = () -> {
            use(d);
            one(db.policyChange(org, d.ref(), enabled, actor, p.seq()));
            return finish(policy(), "policy", p.seq(), p.seq()+1);
        };
        if (!enabled) return tx.restrict("policy", write);
        var response = write.get();
        tx.advance("policy");
        return response;
    }

    private Account roleTarget() {
        Account a = target();
        require(a.id() != actor && !a.owner().equals(tx.actor.owner()), ACCESS_DENIED);
        require(!tx.roleHeld(a), HOLD_REQUIRED);
        return a;
    }

    private void attach(Decision d, Account a) {
        use(d);
        db.grant(org, d, a.id(), actor);
    }

    private Map<String,Object> saveGrants(Account a, List<Grant> removed, Runnable additions,
                                          String resultRef, String change) {
        Supplier<Map<String,Object>> write = () -> {
            removed.forEach(g -> revoke(g.ref()));
            additions.run();
            one(db.touch(org, a, actor, a.name()));
            return finish(result(resultRef, "active", a.seq()+1), resultRef, a.seq()+"/"+(a.seq()+1)+" "+change);
        };
        // Legacy "member" rows name the implicit default and confer no privilege.
        var restrictions = removed.stream().filter(g -> !g.role().equals("member")).map(Grant::ref).toList();
        if (!restrictions.isEmpty()) return tx.restrict(restrictions, write);
        var response = write.get();
        tx.advance(scope);
        return response;
    }

    // A role form is one optimistic write, even if both kinds of responsibility change.
    private Map<String,Object> replaceRoles() {
        body.only("systemRole", "businessRoles", "reason", "confirmed");
        Account a = roleTarget();
        String system = body.text("systemRole");
        require(Set.of("admin", "member").contains(system), INVALID_INPUT);
        if (system.equals("admin")) require(a.kind().equals("personal"), ACCESS_DENIED);
        String reason = body.text("reason");
        require(request.body().get("businessRoles") instanceof List<?>, INVALID_INPUT);
        var requested = (List<?>)request.body().get("businessRoles");
        var desired = new java.util.LinkedHashSet<String>();
        if (system.equals("admin")) desired.add(system);
        for (Object item : requested)
            require(item instanceof String role && BUSINESS.contains(role) && desired.add(role), INVALID_INPUT);

        var current = tx.grants(a);
        var removed = current.stream().filter(g -> !desired.contains(g.role()))
                .filter(g -> !g.role().equals("member") || system.equals("admin")).toList();
        var added = desired.stream().filter(role -> current.stream().noneMatch(g -> g.role().equals(role))).toList();
        require(a.enabled() || added.isEmpty(), ACCESS_DENIED);
        require(!added.isEmpty() || !removed.isEmpty(), ROLE_UNCHANGED);
        require(body.flag("confirmed") || removed.stream().allMatch(g -> g.role().equals("member")), ROLE_CONFIRMATION_REQUIRED);
        String change = current.stream().map(Grant::role).toList() + " -> " + desired;
        return saveGrants(a, removed, () -> {
            // Store the administrator's rationale in the controlled decision, not in the receipt.
            for (Grant old : removed) {
                String ref = uuid();
                db.decide(org, ref, actor, scope, "revoke-" + old.ref(), "workspace", a.seq(), reason);
                use(db.decision(org, ref));
            }
            for (String role : added) {
                String ref = uuid();
                db.decide(org, ref, actor, scope, role, "workspace", a.seq(), reason);
                attach(db.decision(org, ref), a);
            }
        }, scope, change);
    }

    private Map<String,Object> grant() {
        body.only("basisId", "roleKey", "scopeRef");
        Account a = roleTarget();
        require(a.enabled(), ACCESS_DENIED);
        String role = body.text("roleKey");
        String area = body.text("scopeRef");
        require(area.equals("workspace") && ROLES.contains(role), INVALID_INPUT);
        if (role.equals("admin")) require(a.kind().equals("personal"), ACCESS_DENIED);
        var current = tx.grants(a);
        require(current.stream().noneMatch(g -> g.role().equals(role)), DUPLICATE);
        var d = approved("basisId", scope, role, area, a.seq());
        var removed = current.stream().filter(g -> !BUSINESS.contains(role) && !BUSINESS.contains(g.role())).toList();
        return saveGrants(a, removed, () -> attach(d, a), d.ref(), role);
    }

    private void revoke(String ref) {
        one(db.transition(org, db.decision(org, ref), "withdrawn", actor));
    }

    private Map<String,Object> withdraw() {
        body.only("basisId", "reasonRef", "confirmed");
        require(body.flag("confirmed"), ROLE_CONFIRMATION_REQUIRED);
        String basis = ref(body.text("basisId"));
        Decision d = db.decision(org, basis);
        require(d != null && d.status().equals("active"), BASIS_CHANGED);
        var a = find(d.target());
        require(a.id() != actor && !a.owner().equals(tx.actor.owner()), ACCESS_DENIED);
        require(!tx.roleHeld(a), HOLD_REQUIRED);
        var grants = tx.grants(a);
        require(grants.stream().anyMatch(g -> g.ref().equals(basis)), BASIS_CHANGED);
        var reason = approved("reasonRef", a.ref(), "revoke-" + basis, d.scope(), a.seq());
        return tx.restrict(basis, () -> {
            use(reason);
            revoke(basis);
            one(db.touch(org, a, actor, a.name()));
            return finish(result(basis, "withdrawn", a.seq()+1), basis, a.seq(), a.seq()+1);
        });
    }

    private Map<String,Object> configure() {
        body.only("name", "announcement", "sessionMinutes");
        long seq = db.workspace(org).seq();
        match(request.version(), seq);
        require(request.body().get("announcement") instanceof String, INVALID_INPUT);
        require(((String) request.body().get("announcement")).length() <= 120, ANNOUNCEMENT_TOO_LONG);
        String name = body.text("name");
        long minutes = body.number("sessionMinutes");
        require(name.length() <= 24, WORKSPACE_NAME_INVALID);
        require(Set.of(15L,30L,60L,120L,240L,480L).contains(minutes), SESSION_DURATION_INVALID);
        one(db.configure(org, new Workspace(name, (String)request.body().get("announcement"), (int)minutes, seq), actor));
        return finish(result("workspace", "updated", seq+1), "workspace", seq, seq+1);
    }
}
