package cn.mayne.sunmao.identity;

import cn.mayne.sunmao.problem.Problem;

import java.sql.Savepoint;
import java.sql.SQLException;
import java.util.List;
import java.util.function.Function;
import javax.sql.DataSource;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.LocalCacheScope;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.TransactionIsolationLevel;
import org.apache.ibatis.session.SqlSessionFactory;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;

import static cn.mayne.sunmao.identity.IdentityMapper.*;
import static cn.mayne.sunmao.identity.Inputs.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

final class IdentityStore {
    private final SqlSessionFactory factory;
    final RecoveryPoint point;
    final long org;
    final WorkspaceDomain domain;
    private static final System.Logger LOG = System.getLogger(IdentityStore.class.getName());

    IdentityStore(DataSource source, RecoveryPoint point, long org, WorkspaceDomain domain) {
        this.domain = domain;
        this.org = org;
        this.point = point;
        var config = new MybatisConfiguration();
        config.setEnvironment(new Environment("identity", new JdbcTransactionFactory(), source));
        config.setLocalCacheScope(LocalCacheScope.STATEMENT);
        config.setDefaultStatementTimeout(8);
        config.setLogImpl(org.apache.ibatis.logging.nologging.NoLoggingImpl.class);
        config.addMapper(IdentityMapper.class);
        if (domain != null) config.addMapper(domain.mapper());
        factory = new MybatisSqlSessionFactoryBuilder().build(config);
    }

    <T> T execute(String action, Function<Tx,T> operation) {
        Tx tx = null;
        boolean committing = false;
        try (var session = factory.openSession(TransactionIsolationLevel.READ_COMMITTED)) {
            tx = new Tx(session, action);
            tx.checkpoint = tx.db.lock(org);
            if (!action.equals("bootstrap")) point.verify(tx.checkpoint);
            T value = operation.apply(tx);
            committing = true;
            session.commit(true);
            if (tx.blocked) throw new Problem(HOLD_REQUIRED);
            return value;
        } catch (RuntimeException failure) {
            Problem p = Problem.transactionFailure(failure, committing, tx == null ? null : tx.trace);
            if (p.status() >= 500)
                LOG.log(System.Logger.Level.ERROR, "Identity operation stopped: {0} {1}", p.code().name(), p.traceId());
            try (var separate = factory.openSession(TransactionIsolationLevel.READ_COMMITTED)) {
                separate.getMapper(IdentityMapper.class).failure(org, uuid(),
                        tx == null || tx.actor == null ? null : tx.actor.id(), action,
                        tx == null ? "identity" : tx.target, p.traceId(), p.code().name());
                separate.commit(true);
            } catch (RuntimeException unavailable) {
                LOG.log(System.Logger.Level.ERROR, "Identity audit unavailable: {0} {1}", p.code().name(), p.traceId());
                throw p.auditUnavailable();
            }
            throw p;
        }
    }

    final class Tx {
        final IdentityMapper db;
        final SqlSession session;
        final long org = IdentityStore.this.org;
        final String trace = uuid();
        final String action;
        String target = "identity";
        String authority = "session";
        Checkpoint checkpoint;
        Account actor;
        Ticket ticket;
        boolean blocked;

        Tx(SqlSession session, String action) {
            this.session = session;
            this.action = action;
            db = session.getMapper(IdentityMapper.class);
        }

        WorkspaceDomain domain() { return domain; }

        void authenticate(String token, String csrf, boolean allowChange) {
            require(token != null, SESSION_REQUIRED);
            ticket = db.session(org, digest(token));
            require(ticket != null && !db.held(org, ticket.ref()) && ticket.csrf().equals(digest(csrf)), SESSION_REQUIRED);
            var person = db.user(org, ticket.user());
            require(usable(person) && ticket.epoch() == person.epoch() && ticket.owner().equals(person.owner())
                    && person.change() == ticket.mode().equals("change_only"), SESSION_REQUIRED);
            if (ticket.entry() != null) {
                Policy policy = db.policy(org);
                require(policy.enabled() && ticket.entry() == policy.epoch() && !db.held(org, "policy"), SESSION_REQUIRED);
            }
            actor = person;
            authority = person.kind();
            require(allowChange || !person.change(), ACCESS_DENIED);
        }

        boolean usable(Account a) {
            return a != null && a.enabled() && !db.held(org, a.ref());
        }

        List<Grant> grants(Account a) {
            return db.grants(org, a.id()).stream()
                    .filter(g -> g.scope().equals("workspace") && IdentityActions.ROLES.contains(g.role()))
                    .filter(g -> !db.held(org, g.ref())).toList();
        }

        boolean roleHeld(Account a) {
            return db.roleHeld(org, a.id());
        }

        boolean admin() {
            return grants(actor).stream().anyMatch(g -> g.role().equals("admin") && g.scope().equals("workspace"));
        }

        String audit(String result, String change) {
            String id = uuid();
            try {
                db.success(org, id, actor.id(), action, target, trace, authority, result, change);
            } catch (RuntimeException unavailable) {
                throw new Problem(AUDIT_UNAVAILABLE);
            }
            return id;
        }

        void advance(String scope) {
            String next = point.advance(checkpoint.generation(), action, scope, trace);
            one(db.advance(org, next, actor.id(), checkpoint.version()));
        }

        // Called only after checking identity, visibility, version and all business preconditions.
        // A failed restriction must survive both a business rollback and a lost connection.
        <T> T restrict(String scope, java.util.function.Supplier<T> work) {
            return restrict(List.of(scope), work);
        }

        private void hold(List<String> scopes) {
            for (String scope : scopes) db.hold(org, uuid(), actor.id(), action, scope, trace);
            blocked = true;
        }

        <T> T restrict(List<String> scopes, java.util.function.Supplier<T> work) {
            try {
                // One recovery position per transaction, one resolvable hold per affected grant.
                advance(String.join(",", scopes));
            } catch (Problem unavailable) {
                // Even before an atomic rename, the old file may still match. Persist a deny
                // under the same lock instead of relying on the file to become unreadable.
                if (unavailable.code() != HOLD_REQUIRED) throw unavailable;
                hold(scopes);
                return null;
            }
            try {
                Savepoint save = session.getConnection().setSavepoint();
                try {
                    return work.get();
                } catch (RuntimeException failure) {
                    session.getConnection().rollback(save);
                    hold(scopes);
                    return null;
                }
            } catch (SQLException unavailable) {
                throw new Problem(HOLD_REQUIRED);
            }
        }
    }
}
