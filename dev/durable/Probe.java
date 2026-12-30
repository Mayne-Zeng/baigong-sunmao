import cn.mayne.sunmao.agentscope.DurableTurns;
import cn.mayne.sunmao.ai.RunAttempt;
import cn.mayne.sunmao.ai.RunAttempt.*;
import cn.mayne.sunmao.ai.RunRecovery;
import cn.mayne.sunmao.ai.RunRecovery.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agentscope.durable.*;
import io.agentscope.durable.DurableMessages.Input;
import io.agentscope.durable.DurableTypes.*;
import io.agentscope.extensions.durable.jdbc.PostgresBackend;
import org.postgresql.ds.PGSimpleDataSource;

import java.sql.SQLException;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static java.util.UUID.randomUUID;

/** Runs only inside verify-durable.py against a disposable PostgreSQL cluster. */
public final class Probe {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final PGSimpleDataSource db = new PGSimpleDataSource();
    private static final Request request = new Request(13, 17, randomUUID(), randomUUID());

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    // Single-request test fixture. The snapshot stands in for the future business tables.
    private static final class Fixture implements Journal {
        void seed(Request key) throws Exception {
            try (var c = db.getConnection(); var sql = c.prepareStatement(
                    "INSERT INTO fixture(id, data) VALUES(1,?) ON CONFLICT(id) DO UPDATE "
                    + "SET data=excluded.data,writes=0,executions=0,sends=0,permitted=true")) {
                sql.setString(1, JSON.writeValueAsString(RunAttempt.first(key)));
                sql.executeUpdate();
            }
        }
        void execute(String statement) {
            try (var c = db.getConnection(); var sql = c.createStatement()) {
                check(sql.executeUpdate(statement) == 1, "expected one test request");
            } catch (SQLException ex) { throw new IllegalStateException(ex); }
        }
        void counts(int sends, int executions, int writes) throws SQLException {
            try (var c = db.getConnection(); var sql = c.createStatement();
                 var result = sql.executeQuery("SELECT sends,executions,writes FROM fixture")) {
                check(result.next() && result.getInt(1) == sends && result.getInt(2) == executions
                        && result.getInt(3) == writes, "unexpected submission, execution or publication count");
            }
        }
        RunAttempt read() { return locked(null, Locked::current); }
        @Override public <T> T locked(Request key, Function<Locked,T> operation) {
            try (var c = db.getConnection()) {
                c.setAutoCommit(false);
                try (var sql = c.createStatement();
                     var record = sql.executeQuery("SELECT data,permitted FROM fixture WHERE id=1 FOR UPDATE")) {
                    check(record.next(), "fixture missing");
                    var original = JSON.readValue(record.getString(1), RunAttempt.class);
                    check(key == null || key.equals(original.root().ticket().request()), "wrong request");
                    boolean allowed = record.getBoolean(2);
                    var row = new Locked() {
                        RunAttempt value = original;
                        public RunAttempt current() { return value; }
                        public boolean permitted() { return allowed; }
                        public void save(RunAttempt changed) {
                            check(changed.version() == value.version()+1, "version");
                            value = changed;
                        }
                    };
                    T outcome = operation.apply(row);
                    if (row.value != original) {
                        try (var update = c.prepareStatement("UPDATE fixture SET data=?,writes=writes+? WHERE id=1")) {
                            update.setString(1, JSON.writeValueAsString(row.value));
                            update.setInt(2, row.value.state() == State.FINISHED ? 1 : 0);
                            check(update.executeUpdate() == 1, "lost mutation");
                        }
                    }
                    c.commit();
                    return outcome;
                } catch (Exception | Error failure) {
                    c.rollback();
                    throw failure;
                }
            } catch (Exception ex) { throw new IllegalStateException(ex); }
        }
    }

    private final Fixture journal = new Fixture();
    private final RunRecovery worker;
    private final DurableTurns turns;
    private final DurableRuntime runtime;
    private Ticket cancelFailure;
    private volatile boolean failTask;
    private final CountDownLatch inputRejected = new CountDownLatch(1);

    private Probe(SessionBackend backend) {
        runtime = DurableRuntime.builder().backend(backend).harness("probe", "v1", new SyntheticTask())
                .pollInterval(Duration.ofMillis(40)).build();
        turns = new DurableTurns(runtime, "probe", new DurableTurns.Binding() {
            public Input input(Ticket t) { return Input.text(t.request().basis().toString()); }
            public UUID result(Ticket t, TurnView view) throws Unconfirmed {
                if (!t.run().toString().equals(view.output().path("run").asText())) throw new Unconfirmed(null);
                return t.run();
            }
        });
        worker = new RunRecovery(journal, new RuntimePort() {
            public void submit(Ticket t) throws Unconfirmed {
                journal.execute("UPDATE fixture SET sends=sends+1");
                turns.submit(t);
                if ("accept".equals(phase)) {
                    var thread = runtime.getSession(DurableTurns.session(t)).mainThread().key();
                    var receipt = backend.admission(thread, t.submission().toString()).orElseThrow();
                    crash(81, t, receipt.turnId());
                }
            }
            public Optional<Work> lookup(Ticket t, boolean cancellationOnly) throws Unconfirmed, InputChanged {
                var seen = turns.lookup(t, cancellationOnly);
                if ("complete".equals(phase) && seen.isPresent() && seen.get().stage() == Stage.SUCCEEDED)
                    crash(82, t, seen.get().receipt());
                return seen;
            }
            public void cancel(Ticket t, String receipt) throws Unconfirmed {
                if (t.equals(cancelFailure)) throw new Unconfirmed(null);
                turns.cancel(t, receipt);
            }
        });
    }

    private static void crash(int exit, Ticket t, String receipt) {
        System.out.println("HALT " + exit + " " + t.run() + " " + receipt);
        System.out.flush();
        Runtime.getRuntime().halt(exit);
    }

    private final class SyntheticTask implements HarnessAdapter {
        public Capabilities capabilities() {
            return new Capabilities("1", RecoveryBoundary.CHECKPOINT, EventDelivery.COMPLETED, false, List.of("text"));
        }
        public void execute(HarnessContext context) throws Exception {
            var frame = context.frame();
            var t = journal.read().jobs().stream().map(Work::ticket)
                    .filter(ticket -> DurableTurns.session(ticket).equals(frame.turn().thread().session()))
                    .findFirst().orElseThrow();
            if (!turns.mayExecute(worker, t, frame)) {
                if (frame.turn().inputRevision() != 0) inputRejected.countDown();
                settle(context, TurnStatus.FAILED, "input or authorization changed");
                return;
            }
            journal.execute("UPDATE fixture SET executions=executions+1");
            context.commit(new Commit("finish", frame.turn().revision(), DurableJson.value("checkpoint"),
                    List.of(), List.of(), List.of(), List.of(), failTask ? TurnStatus.FAILED : TurnStatus.SUCCEEDED,
                    null, failTask ? null : DurableJson.value(java.util.Map.of("run", t.run().toString())),
                    failTask ? "synthetic failure" : null));
        }
    }

    private void until(Request key, State expected) throws Exception {
        long end = System.nanoTime() + Duration.ofSeconds(12).toNanos();
        do {
            worker.reconcile(key);
            var attempt = journal.read();
            if (attempt.state() == expected) return;
            if (System.nanoTime() >= end) {
                var thread = runtime.getSession(DurableTurns.session(attempt.root().ticket())).mainThread();
                throw new AssertionError("Expected " + expected + ", got " + attempt, runtime.lastFailure(thread.key()));
            }
            Thread.sleep(40);
        } while (true);
    }

    private void verify() throws Exception {
        if (phase.equals("accept")) journal.seed(request);
        var key = journal.read().root().ticket().request();
        switch (phase) {
            case "accept" -> {
                worker.reconcile(key);
                throw new AssertionError("no admission");
            }
            case "complete" -> {
                journal.counts(1, 0, 0);
                check(journal.read().state() == State.CHECKING, "lost claim");
                until(key, State.ACCEPTED);
                runtime.start();
                until(key, State.FINISHED);
                throw new AssertionError("writeback happened before halt");
            }
            case "recover" -> {
                journal.counts(1, 1, 0);
                check(journal.read().state() != State.FINISHED, "already published");
                runtime.start();
                until(key, State.FINISHED);
                worker.reconcile(key);
                Work restored = journal.read().root();
                check(runtime.getSession(DurableTurns.session(restored.ticket())).listTurns(null, 10)
                        .items().size() == 1, "duplicated turn");
                journal.counts(1, 1, 1);
                System.out.println("RESTORED " + restored.ticket().run() + " " + restored.receipt());
            }
            case "cancel" -> {
                journal.seed(request);
                until(request, State.ACCEPTED);
                var parent = journal.read().root().ticket();
                cancelFailure = journal.locked(request, row -> RunRecovery.delegate(row, parent));
                worker.reconcile(request);
                journal.locked(request, row -> { RunRecovery.stop(row); return null; });
                worker.reconcile(request);
                check(journal.read().state() == State.STOPPING, "lost child cancellation failure");
                check(!worker.mayExecute(parent) && !worker.mayExecute(cancelFailure), "stop ineffective");
                journal.counts(2, 0, 0);
                System.out.println("PENDING child cancellation");
            }
            case "settle" -> {
                check(journal.read().state() == State.STOPPING, "lost pending state");
                worker.reconcile(key);
                runtime.start();
                until(key, State.STOPPED);
                for (var w : journal.read().jobs())
                    check(turns.lookup(w.ticket(), false).orElseThrow().stage() == Stage.CANCELLED, "not cancelled");
                journal.counts(2, 0, 0);
                System.out.println("STOPPED both original admissions");
            }
            case "retry" -> {
                journal.seed(request);
                failTask = true;
                runtime.start();
                until(request, State.FAILED);
                var old = journal.read();
                failTask = false;
                var fresh = journal.locked(request, row -> RunRecovery.rerun(row, old.version()));
                check(!worker.mayExecute(old.root().ticket()), "old attempt active");
                until(request, State.FINISHED);
                check(journal.read().root().ticket().equals(fresh) && !fresh.equals(old.root().ticket())
                        && turns.lookup(old.root().ticket(), false).orElseThrow().stage() == Stage.FAILED, "lost attempt");
                journal.counts(2, 2, 1);
                System.out.println("RERUN new attempt only");
            }
            case "edit" -> {
                journal.seed(request);
                until(request, State.ACCEPTED);
                Work before = journal.read().root();
                var thread = runtime.getSession(DurableTurns.session(before.ticket())).mainThread();
                thread.editQueuedInput("replace", before.receipt(), 0, Input.text("changed"));
                check(runtime.backend().turn(thread.key(), before.receipt()).inputRevision() == 1, "edit not applied");
                runtime.start();
                check(inputRejected.await(10, TimeUnit.SECONDS), "executor did not reject changed input");
                until(request, State.STOPPED);
                journal.counts(1, 0, 0);
                System.out.println("REJECTED changed input under the same admission");
            }
            case "revoke" -> {
                journal.seed(request);
                until(request, State.ACCEPTED);
                journal.execute("UPDATE fixture SET permitted=false");
                worker.reconcile(request);
                runtime.start();
                until(request, State.STOPPED);
                journal.counts(1, 0, 0);
                System.out.println("REVOKED no output");
            }
            default -> throw new IllegalArgumentException();
        }
    }

    private static String phase;
    public static void main(String[] args) throws Exception {
        phase = args[0];
        db.setServerNames(new String[]{"127.0.0.1"});
        db.setPortNumbers(new int[]{Integer.parseInt(args[1])});
        db.setDatabaseName("durable_probe");
        db.setUser("postgres");
        db.setPassword(System.getenv("PROBE_PASSWORD"));
        if (phase.equals("accept")) {
            PostgresBackend.initializeSchema(db);
            try (var c = db.getConnection(); var sql = c.createStatement()) {
                sql.execute("CREATE TABLE fixture(id integer PRIMARY KEY,data text NOT NULL,"
                        + "writes int DEFAULT 0,executions int DEFAULT 0,sends int DEFAULT 0,permitted boolean DEFAULT true)");
            }
        }
        try (var backend = PostgresBackend.builder().dataSource(db).build()) {
            var probe = new Probe(backend);
            try (var runtime = probe.runtime) { probe.verify(); }
        }
    }
}
