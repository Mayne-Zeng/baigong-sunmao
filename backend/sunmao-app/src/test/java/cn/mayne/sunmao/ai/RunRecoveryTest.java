package cn.mayne.sunmao.ai;

import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import cn.mayne.sunmao.ai.RunAttempt.*;
import cn.mayne.sunmao.ai.RunRecovery.*;

import static org.assertj.core.api.Assertions.*;

@Timeout(15)
class RunRecoveryTest {
    private final Request key = new Request(3, 6, UUID.randomUUID(), UUID.randomUUID());
    private final LocalJournal store = new LocalJournal();
    private final Ticket first = store.current().root().ticket();
    private final FakeRuntime runtime = new FakeRuntime();
    private final RunRecovery worker = new RunRecovery(store, runtime);

    private class LocalJournal implements Journal, Locked {
        private RunAttempt value = RunAttempt.first(key);
        boolean permission = true;
        int writes;
        Runnable afterClaim;
        @Override public <T> T locked(Request request, Function<Locked,T> callback) {
            assertThat(request).isEqualTo(key);
            T outcome;
            Runnable hook = null;
            synchronized (this) {
                var before = value;
                outcome = callback.apply(this);
                if (value != before && value.root().stage() == Stage.CHECKING) {
                    hook = afterClaim;
                    afterClaim = null;
                }
            }
            if (hook != null) hook.run();
            return outcome;
        }
        @Override public RunAttempt current() { return value; }
        @Override public boolean permitted() { return permission; }
        @Override public void save(RunAttempt attempt) {
            assertThat(attempt.version()).isEqualTo(value.version() + 1);
            if (attempt.state() == State.FINISHED) writes++;
            value = attempt;
        }
    }

    private class FakeRuntime implements RuntimePort {
        int sends;
        boolean lost;
        boolean unknown;
        Runnable inFlight;
        Runnable onRead;
        final Map<Ticket,Work> evidence = new HashMap<>();
        final Map<Ticket,Integer> cancels = new HashMap<>();
        Ticket unreliable;

        void record(Ticket t, Stage stage, long revision) {
            evidence.put(t, new Work(t, stage, t.submission().toString(), revision,
                    stage == Stage.SUCCEEDED ? UUID.randomUUID() : null));
        }
        @Override public void submit(Ticket t) throws Unconfirmed {
            assertThat(Thread.holdsLock(store)).isFalse();
            sends++;
            if (inFlight != null) inFlight.run();
            if (!unknown) record(t, Stage.ACCEPTED, 0);
            if (lost) throw new Unconfirmed(null);
        }
        @Override public Optional<Work> lookup(Ticket t, boolean cancellationOnly) {
            assertThat(Thread.holdsLock(store)).isFalse();
            var result = Optional.ofNullable(evidence.get(t));
            if (onRead != null) {
                var action = onRead;
                onRead = null;
                action.run();
            }
            return result;
        }
        @Override public void cancel(Ticket t, String receipt) throws Unconfirmed {
            assertThat(Thread.holdsLock(store)).isFalse();
            assertThat(receipt).isEqualTo(t.submission().toString());
            if (cancels.merge(t, 1, Integer::sum) == 1 && t.equals(unreliable))
                throw new Unconfirmed(null);
            record(t, Stage.CANCELLED, evidence.get(t).revision() + 1);
        }
    }

    private void poll() { worker.reconcile(key); }
    private void stop() { store.locked(key, row -> { RunRecovery.stop(row); return null; }); }
    private Ticket rerun(long version) { return store.locked(key, row -> RunRecovery.rerun(row, version)); }
    private void check(State expected) { assertThat(store.current().state()).isEqualTo(expected); }
    private Ticket delegate() { return store.locked(key, row -> RunRecovery.delegate(row, first)); }

    @Test void lostReceiptAndLostWritebackRecoverTheSameTicket() {
        runtime.lost = true;
        poll();
        check(State.CHECKING);
        poll();
        check(State.ACCEPTED);
        runtime.record(first, Stage.RUNNING, 1);
        poll();
        check(State.RUNNING);
        runtime.record(first, Stage.WAITING, 2);
        poll();
        check(State.WAITING);
        runtime.record(first, Stage.SUCCEEDED, 3);
        new RunRecovery(store, runtime).reconcile(key);
        var completed = store.current();
        runtime.record(first, Stage.SUCCEEDED, 4);
        poll();
        check(State.FINISHED);
        assertThat(store.current()).isSameAs(completed);
        assertThat(store.writes).isOne();
        assertThat(runtime.sends).isOne();
        assertThat(worker.mayExecute(first)).isFalse();
    }

    @Test void noReceiptNeverMeansPermissionToSendAgain() {
        runtime.unknown = true;
        poll();
        poll();
        check(State.CHECKING);
        stop();
        poll();
        check(State.STOPPING);
        runtime.record(first, Stage.SUCCEEDED, 5);
        poll();
        check(State.STOPPED);
        assertThat(store.current().root().result()).isNull();
        assertThat(runtime.sends).isOne();
        assertThat(store.writes).isZero();
        assertThatThrownBy(() -> rerun(store.current().version())).isInstanceOf(IllegalStateException.class);
    }

    @Test void secondHostFindsAnInFlightClaimAndLateAdmissionCanOnlyBeCancelled() throws Exception {
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        runtime.inFlight = () -> {
            entered.countDown();
            try { assertThat(release.await(5, TimeUnit.SECONDS)).isTrue(); }
            catch (InterruptedException ex) { throw new AssertionError(ex); }
        };
        try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
            var firstHost = threads.submit(this::poll);
            assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
            new RunRecovery(store, runtime).reconcile(key);
            stop();
            check(State.STOPPING);
            assertThat(worker.mayExecute(first)).isFalse();
            release.countDown();
            firstHost.get();
        }
        check(State.STOPPED);
        assertThat(runtime.sends).isOne();
        assertThat(runtime.cancels.get(first)).isOne();
    }

    @Test void stopBeforeDispatchPreventsContact() {
        store.afterClaim = this::stop;
        poll();
        check(State.STOPPED);
        assertThat(runtime.sends).isZero();
        assertThatThrownBy(this::delegate).isInstanceOf(IllegalStateException.class);
    }

    @Test void revocationBeforeDispatchPermanentlyClosesTheRequest() {
        store.afterClaim = () -> store.permission = false;
        poll();
        store.permission = true;
        poll();
        check(State.STOPPED);
        assertThat(runtime.sends).isZero();
    }

    @Test void revokeBetweenReadingAndAcceptingAResult() {
        poll();
        runtime.record(first, Stage.SUCCEEDED, 1);
        runtime.onRead = () -> store.permission = false;
        poll();
        check(State.STOPPED);
        assertThat(store.writes).isZero();
        assertThat(store.current().root().result()).isNull();
    }

    @Test void failedChildCancellationIsRetriedIndependentlyOfTheOtherJobs() {
        poll();
        var child = delegate();
        var sibling = delegate();
        poll();
        runtime.unreliable = child;
        stop();
        poll();
        check(State.STOPPING);
        assertThat(runtime.cancels).containsEntry(first, 1).containsEntry(sibling, 1).containsEntry(child, 1);
        poll();
        check(State.STOPPED);
        assertThat(runtime.cancels).containsEntry(first, 1).containsEntry(sibling, 1).containsEntry(child, 2);
        assertThatThrownBy(() -> rerun(store.current().version())).isInstanceOf(IllegalStateException.class);
    }

    @Test void failureWaitsForChildrenAndOnlyExplicitRerunCreatesAnAttempt() {
        poll();
        var child = delegate();
        poll();
        runtime.unreliable = child;
        runtime.record(first, Stage.FAILED, 1);
        poll();
        check(State.STOPPING);
        assertThatThrownBy(() -> rerun(store.current().version())).isInstanceOf(IllegalStateException.class);
        poll();
        check(State.FAILED);
        var version = store.current().version();
        assertThatThrownBy(() -> rerun(version - 1)).isInstanceOf(IllegalStateException.class);
        var next = rerun(version);
        assertThat(next.run()).isNotEqualTo(first.run());
        assertThat(next.submission()).isNotEqualTo(first.submission());
        assertThat(store.current().number()).isEqualTo(2);
        assertThat(worker.mayExecute(first)).isFalse();
        assertThatThrownBy(() -> rerun(version)).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(this::delegate).isInstanceOf(IllegalStateException.class);
        stop();
        poll();
        check(State.STOPPED);
        assertThat(runtime.sends).isEqualTo(2);
    }

    @Test void oldHostReadsSuccessButCannotCompleteANewerAttempt() {
        poll();
        runtime.record(first, Stage.SUCCEEDED, 2);
        runtime.onRead = () -> {
            runtime.record(first, Stage.FAILED, 3);
            poll();
            rerun(store.current().version());
            poll();
        };
        poll();
        check(State.ACCEPTED);
        assertThat(store.current().number()).isEqualTo(2);
        assertThat(store.writes).isZero();
        assertThat(runtime.sends).isEqualTo(2);
    }

    @Test void stopWinsBeforeRerunAndStaleCompletionCannotPublish() {
        poll();
        runtime.record(first, Stage.SUCCEEDED, 2);
        runtime.onRead = () -> {
            runtime.record(first, Stage.FAILED, 3);
            poll();
            check(State.FAILED);
            stop();
            assertThatThrownBy(() -> rerun(store.current().version())).isInstanceOf(IllegalStateException.class);
        };
        poll();
        check(State.STOPPED);
        assertThat(store.writes).isZero();
    }

    @Test void queuingClaimAndCancellationMayShareOneCheckpointRevision() {
        poll();
        runtime.record(first, Stage.RUNNING, 0);
        poll();
        check(State.RUNNING);
        runtime.record(first, Stage.ACCEPTED, 0);
        poll();
        check(State.RUNNING);
        stop();
        runtime.record(first, Stage.CANCELLING, 0);
        poll();
        check(State.STOPPING);
        runtime.record(first, Stage.CANCELLED, 0);
        poll();
        check(State.STOPPED);
        assertThat(runtime.cancels).isEmpty();
    }

    @Test void cancellationReportedByTheRuntimeAlsoClosesTheRequest() {
        poll();
        runtime.record(first, Stage.CANCELLED, 0);
        poll();
        check(State.STOPPED);
        assertThatThrownBy(() -> rerun(store.current().version())).isInstanceOf(IllegalStateException.class);
        poll();
        assertThat(runtime.sends).isOne();
    }

    @Test void cancellingCannotBecomeARetryableFailure() {
        poll();
        runtime.record(first, Stage.CANCELLING, 0);
        poll();
        check(State.STOPPING);
        assertThat(worker.mayExecute(first)).isFalse();
        runtime.record(first, Stage.CANCELLED, 1);
        poll();
        check(State.STOPPED);
        assertThatThrownBy(() -> rerun(store.current().version())).isInstanceOf(IllegalStateException.class);
    }

    @Test void wrongCoordinatesOrReceiptsAndOutOfOrderProgressAreRejected() {
        poll();
        runtime.record(first, Stage.RUNNING, 3);
        poll();
        var saved = store.current();
        runtime.record(first, Stage.WAITING, 2);
        poll();
        runtime.record(first, Stage.SUCCEEDED, 3);
        poll();
        runtime.evidence.put(first, new Work(first, Stage.SUCCEEDED, "other", 4, UUID.randomUUID()));
        poll();
        var other = Ticket.issue(new Request(9, 8, key.id(), key.basis()), null);
        runtime.record(other, Stage.SUCCEEDED, 5);
        runtime.evidence.put(first, runtime.evidence.get(other));
        poll();
        assertThat(store.current()).isSameAs(saved);
        assertThat(store.writes).isZero();
        assertThatThrownBy(() -> saved.attach(other)).isInstanceOf(IllegalArgumentException.class);
    }
}
