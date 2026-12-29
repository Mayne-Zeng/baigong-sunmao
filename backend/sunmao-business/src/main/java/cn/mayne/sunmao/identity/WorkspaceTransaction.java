package cn.mayne.sunmao.identity;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import static cn.mayne.sunmao.identity.Inputs.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

/** Transaction-bound capabilities. Never export a session, account secrets or a commit operation. */
public final class WorkspaceTransaction {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final IdentityStore.Tx tx;
    WorkspaceTransaction(IdentityStore.Tx tx) { this.tx = tx; }

    public <T> T mapper(Class<T> type) {
        require(type == tx.domain().mapper(), ACCESS_DENIED);
        return tx.session.getMapper(type);
    }

    public long org() { return tx.org; }
    public long actor() { return tx.actor.id(); }
    public String person() { return tx.actor.ref(); }
    public String trace() { return tx.trace; }
    public void target(String scope) { tx.target = scope; }
    public void authority(String role) { tx.authority = role; }
    public void advance() { tx.advance(tx.target); }
    public <T> T restrict(String scope, Supplier<T> operation) { return tx.restrict(scope, operation); }
    public static String reference(String value) { return ref(value); }
    public static void version(String header, long expected) { match(header, expected); }
    public static void updated(int count) { one(count); }
    public static String fingerprint(String body) { return digest(body); }

    public record Person(long id, String ref, String name, String login, boolean active, boolean owns, boolean samePerson) {}
    private Person person(IdentityMapper.Account a) {
        boolean active = tx.usable(a) && !a.change() && (a.kind().equals("personal")
                || tx.db.policy(tx.org).enabled() && !tx.db.held(tx.org, "policy"));
        return new Person(a.id(), a.ref(), a.name(), a.login(), active,
                active && tx.grants(a).stream().anyMatch(g -> g.role().equals("product")),
                a.owner().equals(tx.actor.owner()));
    }
    public Person account(String publicId) {
        var a = tx.db.account(tx.org, ref(publicId));
        require(a != null, NOT_FOUND);
        return person(a);
    }
    public List<Person> people() { return tx.db.accounts(tx.org).stream().map(this::person).toList(); }
    public boolean samePerson(String first, String second) {
        return tx.db.account(tx.org,ref(first)).owner().equals(tx.db.account(tx.org,ref(second)).owner());
    }
    public boolean canCreate() { return person(tx.actor).owns(); }

    public record Receipt(String trace, String fingerprint, Map<String,Object> result) {}
    public Receipt original(String operation, String scope, String key) {
        var r = tx.db.original(tx.org, actor(), operation, scope, id(key));
        return r == null ? null : new Receipt(r.trace(), r.fingerprint(),
                JSON.readValue(r.body(), new TypeReference<Map<String,Object>>() {}));
    }
    public Map<String,Object> finish(String key, String fingerprint, String id, long seq, String change) {
        return finish(key,fingerprint,id,seq,change,Map.of());
    }
    public Map<String,Object> finish(String key, String fingerprint, String id, long seq, String change,
                                     Map<String,Object> references) {
        require(java.util.Set.of("revision","digest","fileRef","size","scan","manifestRef").containsAll(references.keySet()),INVALID_INPUT);
        String event = tx.audit(id, change);
        Map<String,Object> result = Map.of("id", id, "seq", seq, "state", "saved", "operationId", tx.action,
                "scope", tx.target, "traceId", trace());
        result = new java.util.LinkedHashMap<>(result);
        result.putAll(references);
        tx.db.receipt(org(), actor(), tx.action, tx.target, key, fingerprint, JSON.writeValueAsString(result), event);
        return result;
    }
}
