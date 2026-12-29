package cn.mayne.sunmao.identity;

import cn.mayne.sunmao.problem.Problem;
import cn.mayne.sunmao.problem.ProblemCode;

import java.io.IOException;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;

import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import static cn.mayne.sunmao.identity.IdentityMapper.*;
import static cn.mayne.sunmao.identity.Inputs.*;
import static cn.mayne.sunmao.identity.IdentityCode.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

public final class IdentityService {
    private final IdentityStore store;
    private final WorkspaceDomain domain;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(12);
    private final String absent = encoder.encode(uuid());
    private final Runnable afterPasswordCommit;

    public IdentityService(DataSource source, Path directory, UUID deployment, long org) {
        this(source, directory, deployment, org, () -> {});
    }

    IdentityService(DataSource source, Path directory, UUID deployment, long org, Runnable afterPasswordCommit) {
        this(source, directory, deployment, org, afterPasswordCommit, null);
    }

    public IdentityService(DataSource source, Path directory, UUID deployment, long org, WorkspaceDomain domain) {
        this(source, directory, deployment, org, () -> {}, domain);
    }

    private IdentityService(DataSource source, Path directory, UUID deployment, long org,
                            Runnable afterPasswordCommit, WorkspaceDomain domain) {
        require(org > 0, INVALID_INPUT);
        this.domain = domain;
        this.store = new IdentityStore(source, new RecoveryPoint(directory, deployment), org, domain);
        this.afterPasswordCommit = afterPasswordCommit;
    }

    public record Browser(String token, String csrf) {
        @Override public String toString() { return "Browser[protected]"; }
    }

    public void bootstrap(Map<String,Object> values) {
        Inputs input = new Inputs(values);
        String hash = encoder.encode(input.secret("initialPassword"));
        String login = input.login(true);
        String operator = id(input.text("operator"));
        String name = input.text("displayName");
        store.execute("bootstrap", tx -> {
            long org = tx.org;
            var db = tx.db;
            require(tx.checkpoint == null && db.policy(org) == null && db.accounts(org).isEmpty(), HOLD_REQUIRED);
            String generation;
            try {
                generation = store.point.consume();
            } catch (IOException unavailable) {
                throw new Problem(HOLD_REQUIRED);
            }
            String person = uuid();
            long actor = db.create(org, person, login, name, "personal", operator, hash, null);
            tx.actor = db.user(org, actor);
            tx.target = person;
            tx.authority = "bootstrap/" + operator;
            String ref = uuid();
            db.start(org, store.point.deployment().toString(), generation, actor);
            String closed = uuid();
            db.decide(org, closed, actor, "policy", "close", "workspace", 1, "首次关闭预置入口");
            one(db.transition(org, db.decision(org, closed), "active", actor));
            db.seal(org, operator, closed, actor);
            db.initWorkspace(org, actor);
            db.decide(org, ref, actor, person, "admin", "workspace", 1, "首次开通");
            var d = db.decision(org, ref);
            one(db.transition(org, d, "active", actor));
            db.grant(org, d, actor, actor);
            tx.audit(person, "opened/sealed");
            return null;
        });
    }

    /** Offline only. A resolution always applies the restriction before clearing the hold. */
    public void resolve(String holdRef, String reviewRef, String reviewer, String password) {
        Account owner = store.execute("verifyReviewer", tx -> tx.db.login(tx.org, reviewer));
        boolean valid = owner != null && encoder.matches(password, owner.hash());
        store.execute("resolveHold", tx -> {
            long org = tx.org;
            var db = tx.db;
            require(valid && owner.equals(db.login(org, reviewer)) && tx.usable(owner)
                    && !owner.change() && owner.kind().equals("personal"), ACCESS_DENIED);
            tx.actor = owner;
            require(tx.admin(), ACCESS_DENIED);
            var hold = db.openHold(org, ref(holdRef));
            require(hold != null, NOT_FOUND);
            String scope = hold.scope();
            tx.target = hold.ref();
            tx.authority = "offline/" + id(reviewRef);
            switch (hold.action()) {
                case "manageAccount", "deleteAccount" -> {
                    Account account = db.account(org, ref(scope));
                    require(account != null && account.id() != owner.id(), BASIS_CHANGED);
                    one(db.status(org, account, owner.id(), false, false));
                    db.end(org, account.id(), owner.id(), "", true);
                }
                case "logout" -> {
                    var t = db.session(org, scope);
                    if (t != null) one(db.end(org, t.user(), owner.id(), scope, false));
                }
                case "setPolicy" -> {
                    Policy p = db.policy(org);
                    String decision = uuid();
                    db.decide(org, decision, owner.id(), "policy", "close", "workspace", p.seq(), reviewRef);
                    one(db.transition(org, db.decision(org, decision), "active", owner.id()));
                    one(db.policyChange(org, decision, false, owner.id(), p.seq()));
                }
                case "restrict", "grantRole" -> {
                    Decision d = db.decision(org, ref(scope));
                    require(d != null, BASIS_CHANGED);
                    boolean retired = d.purpose().equals("writer") || d.purpose().equals("reviewer");
                    require(d.status().equals("active") || retired && d.status().equals("withdrawn"), BASIS_CHANGED);
                    Account account = db.account(org, d.target());
                    require(account != null && account.id() != owner.id()
                            && !account.owner().equals(owner.owner()), BASIS_CHANGED);
                    if (d.status().equals("active")) one(db.transition(org, d, "withdrawn", owner.id()));
                    if (d.purpose().equals("writer")) {
                        for (var g : db.grants(org, account.id())) {
                            if (g.role().equals("reviewer") && g.scope().equals(d.scope()) && !db.held(org, g.ref()))
                                one(db.transition(org, db.decision(org, g.ref()), "withdrawn", owner.id()));
                        }
                    }
                    one(db.touch(org, account, owner.id(), account.name()));
                }
                default -> {
                    require(tx.domain() != null, BASIS_CHANGED);
                    tx.domain().resolve(new WorkspaceTransaction(tx), hold.action(), scope, reviewRef);
                }
            }
            String event = tx.audit(hold.ref(), "restricted/" + hold.action());
            db.resolve(org, hold.ref(), event, reviewRef);
            tx.advance(hold.ref());
            return null;
        });
    }

    public boolean ready() {
        return store.execute("ready", tx -> tx.db.policy(tx.org) != null);
    }

    public String principal(Browser browser, boolean allowChange) {
        return store.execute("authenticate", tx -> {
            tx.authenticate(browser.token(), browser.csrf(), allowChange);
            return tx.actor.ref();
        });
    }

    public Map<String,Object> session(Browser b) {
        return store.execute("session", tx -> {
            if (b.token() != null) {
                try {
                    tx.authenticate(b.token(), b.csrf(), true);
                    return view(tx.actor, tx.ticket, b.csrf());
                } catch (Problem failure) {
                    if (failure.code() != SESSION_REQUIRED) throw failure;
                }
            }
            return anonymous(tx, b.csrf());
        });
    }

    private static Map<String,Object> anonymous(IdentityStore.Tx tx, String csrf) {
        return Map.of("state", "anonymous", "csrfToken", csrf,
                "presetEnabled", tx.db.policy(tx.org).enabled() && !tx.db.held(tx.org, "policy"));
    }

    private static Map<String,Object> view(Account a, Ticket t, String csrf) {
        if (a.change()) return Map.of("state", "change_only", "entryEpoch",
                t.entry() == null ? a.epoch() : t.entry(), "csrfToken", csrf);
        return Map.of("state", "authenticated", "personId", a.ref(), "csrfToken", csrf);
    }

    private static Map<String,Object> issue(IdentityStore.Tx tx, Browser next, Long entry) {
        var a = tx.actor;
        Ticket t = new Ticket(digest(next.token()), a.id(), a.owner(), a.epoch(), entry,
                a.change() ? "change_only" : "normal", digest(next.csrf()));
        tx.db.issue(tx.org, t, tx.db.workspace(tx.org).minutes());
        tx.target = a.ref();
        tx.authority = a.kind();
        tx.audit(a.ref(), t.mode() + "/" + a.epoch());
        return view(a, t, next.csrf());
    }

    private record Attempt(Account account, Policy policy) {}

    public Map<String,Object> login(Browser current, Browser next, Map<String,Object> fields) {
        var input = new Inputs(fields);
        var attempt = store.execute("login", tx -> {
            input.only("method", "loginName", "password");
            require(fields.get("password") instanceof String, INVALID_INPUT);
            var policy = tx.db.policy(tx.org);
            if ("preset".equals(input.text("method")))
                require(policy.enabled() && !tx.db.held(tx.org, "policy"), ENTRY_CLOSED);
            else require("personal".equals(input.text("method")), INVALID_INPUT);
            if (current.token() != null) {
                var existing = tx.db.session(tx.org, digest(current.token()));
                if (existing != null) {
                    try {
                        tx.authenticate(current.token(), current.csrf(), true);
                        throw new Problem(ACCESS_DENIED);
                    } catch (Problem p) {
                        if (p.code() != SESSION_REQUIRED) throw p;
                    }
                }
            }
            return new Attempt(tx.db.login(tx.org, input.login(false)), policy);
        });
        Account original = attempt.account();
        String password = (String) fields.get("password");
        boolean matched = password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= 72
                && encoder.matches(password, original == null ? absent : original.hash());
        return store.execute("login", tx -> {
            Account a = tx.db.login(tx.org, input.login(false));
            require(matched && tx.usable(a) && a.equals(original) && a.kind().equals(fields.get("method")), ACCESS_DENIED);
            Long entry = null;
            if (a.kind().equals("preset")) {
                Policy p = tx.db.policy(tx.org);
                require(p.enabled() && p.epoch() == attempt.policy().epoch() && !tx.db.held(tx.org, "policy"), ENTRY_CLOSED);
                entry = p.epoch();
            }
            tx.actor = a;
            return issue(tx, next, entry);
        });
    }

    public Map<String,Object> password(Browser current, Browser next, Map<String,Object> fields) {
        var input = new Inputs(fields);
        Account original = store.execute("changePassword", tx -> {
            tx.authenticate(current.token(), current.csrf(), true);
            input.only("newPassword");
            input.secret("newPassword");
            return tx.actor;
        });
        String password = input.secret("newPassword");
        boolean reused = encoder.matches(password, original.hash());
        String hash = encoder.encode(password);
        Long entry = store.execute("changePassword", tx -> {
            tx.authenticate(current.token(), current.csrf(), true);
            require(tx.actor.equals(original), CREDENTIAL_CHANGED);
            require(!reused, PASSWORD_REUSED);
            tx.target = original.ref();
            one(tx.db.password(tx.org, original, original.id(), hash, false));
            tx.db.end(tx.org, original.id(), original.id(), "", true);
            tx.audit(original.ref(), original.seq() + "/" + (original.seq()+1));
            tx.advance(original.ref());
            return tx.ticket.entry();
        });
        afterPasswordCommit.run();
        return store.execute("issueSession", tx -> {
            var a = tx.db.user(tx.org, original.id());
            require(tx.usable(a) && a.epoch() == original.epoch()+1 && a.owner().equals(original.owner())
                    && !a.change(), CREDENTIAL_CHANGED);
            if (entry != null) {
                Policy p = tx.db.policy(tx.org);
                require(p.enabled() && p.epoch() == entry && !tx.db.held(tx.org, "policy"), ENTRY_CLOSED);
            }
            tx.actor = a;
            return issue(tx, next, entry);
        });
    }

    public Map<String,Object> logout(Browser current, String csrf) {
        return store.execute("logout", tx -> {
            tx.authenticate(current.token(), current.csrf(), true);
            tx.target = tx.actor.ref();
            return tx.restrict(tx.ticket.ref(), () -> {
                one(tx.db.end(tx.org, tx.actor.id(), tx.actor.id(), tx.ticket.ref(), false));
                tx.audit(tx.target, "ended");
                return anonymous(tx, csrf);
            });
        });
    }

    public record Request(String op, String target, String key, String version, Map<String,Object> body) {
        @Override public String toString() { return "IdentityRequest[" + op + "]"; }
    }

    public Map<String,Object> handle(Browser browser, Request request) {
        String op = request.op();
        if (domain != null && domain.deferred(request)) {
            var plan = store.execute(op, tx -> {
                tx.authenticate(browser.token(), browser.csrf(), false);
                return domain.prepare(new WorkspaceTransaction(tx),request);
            });
            plan.run();
            return store.execute(op, tx -> {
                tx.authenticate(browser.token(), browser.csrf(), false);
                return plan.finish(new WorkspaceTransaction(tx));
            });
        }
        String hash = null;
        if (op.equals("createAccount") || (op.equals("manageAccount") && "reset".equals(request.body().get("action")))) {
            String initial = store.execute(op, tx -> {
                tx.authenticate(browser.token(), browser.csrf(), false);
                require(tx.admin(), ACCESS_DENIED);
                return new Inputs(request.body()).secret("initialPassword");
            });
            hash = encoder.encode(initial);
        }
        String encoded = hash;
        return store.execute(op, tx -> {
            tx.authenticate(browser.token(), browser.csrf(), false);
            if (tx.domain() != null && tx.domain().handles(request))
                return tx.domain().execute(new WorkspaceTransaction(tx), request);
            return new IdentityActions(tx, request).run(encoded);
        });
    }

    // This is a prerequisite for an independently authenticated job or engineering grant.
    // It never grants access to an object, or accepts a PC session as that grant.
    public boolean allows(String person, String scope, String role) {
        return store.execute("authority", tx -> {
            var a = tx.db.account(tx.org, ref(person));
            return tx.usable(a) && !a.change() && tx.grants(a).stream()
                    .anyMatch(g -> g.scope().equals(scope) && g.role().equals(role));
        });
    }

    public void rejected(String action, ProblemCode code) {
        store.execute(action, tx -> { throw new Problem(code); });
    }
}
