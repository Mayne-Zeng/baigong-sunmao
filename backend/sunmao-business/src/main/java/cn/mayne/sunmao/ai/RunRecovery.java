package cn.mayne.sunmao.ai;

import java.util.List;
import java.util.Optional;
import java.util.function.Function;

import cn.mayne.sunmao.ai.RunAttempt.*;

/** A single reconciliation pass. Runtime calls always happen outside the request transaction. */
public final class RunRecovery {
    /**
     * Lock the original request, reload the current attempt and recheck the binding and actor.
     * A save retains past attempts and commits the business write once on entry to FINISHED.
     * The caller owns command deduplication, user authorization and audit in the same transaction.
     */
    public interface Journal {
        <T> T locked(Request request, Function<Locked,T> change);
    }

    public interface Locked {
        RunAttempt current();
        boolean permitted();
        void save(RunAttempt updated);
    }

    public interface RuntimePort {
        /** Dispatch only a newly claimed ticket. Execution itself must call mayExecute before work. */
        void submit(Ticket ticket) throws Unconfirmed;
        /** Never submits. Empty means that acceptance is still unknown. */
        Optional<Work> lookup(Ticket ticket, boolean cancellationOnly) throws Unconfirmed, InputChanged;
        /** Request cancellation of this exact admission. Only a subsequent lookup proves it. */
        void cancel(Ticket ticket, String receipt) throws Unconfirmed;
    }

    /** A verified mismatch permanently closes this request, unlike a temporary lookup failure. */
    public static final class InputChanged extends Exception {}

    public static final class Unconfirmed extends Exception {
        public Unconfirmed(Throwable cause) { super(cause); }
    }

    private final Journal journal;
    private final RuntimePort runtime;

    public RunRecovery(Journal journal, RuntimePort runtime) {
        this.journal = journal;
        this.runtime = runtime;
    }

    /** Invoke only after the explicit rerun command, its original key and input have been checked. */
    public static Ticket rerun(Locked row, long expectedVersion) {
        if (!row.permitted()) throw new IllegalStateException("Execution no longer permitted");
        var next = row.current().rerun(expectedVersion);
        row.save(next);
        return next.root().ticket();
    }

    public static void stop(Locked row) {
        var now = row.current();
        var next = now.stop();
        if (next != now) row.save(next);
    }

    public static Ticket delegate(Locked row, Ticket parent) {
        var now = row.current();
        if (!row.permitted() || !now.root().ticket().equals(parent))
            throw new IllegalStateException("No active parent");
        var child = Ticket.issue(parent.request(), parent.run());
        row.save(now.attach(child));
        return child;
    }

    private RunAttempt recheck(Locked row) {
        if (!row.permitted()) stop(row);
        return row.current();
    }

    /** Called by the executor too, including after a host restart. Does not grant tool access. */
    public boolean mayExecute(Ticket ticket) {
        return journal.locked(ticket.request(), row -> {
            var attempt = recheck(row);
            Work w = attempt.find(ticket);
            return !attempt.cancelling() && w != null && !w.stage().terminal()
                    && w.stage() != Stage.QUEUED && w.stage() != Stage.CANCELLING;
        });
    }

    private enum Action { SUBMIT, LOOKUP, SKIP }

    private Action claim(Locked row, Ticket ticket) {
        var attempt = recheck(row);
        Work w = attempt.find(ticket);
        if (w == null || w.stage().terminal()) return Action.SKIP;
        if (w.stage() != Stage.QUEUED) return Action.LOOKUP;
        if (attempt.cancelling()) {
            row.save(attempt.replace(w.cancel()));
            return Action.SKIP;
        }
        row.save(attempt.replace(w.claim()));
        return Action.SUBMIT;
    }

    private boolean beforeSubmit(Locked row, Ticket ticket) {
        var attempt = recheck(row);
        Work w = attempt.find(ticket);
        if (w == null || w.stage() != Stage.CHECKING) return false;
        if (!attempt.cancelling()) return true;
        // Only the holder of the one-shot claim knows it has not contacted the runtime.
        row.save(attempt.replace(w.cancel()));
        return false;
    }

    /** Returns the verified receipt if the runtime still needs cancellation. */
    private String observe(Locked row, Ticket ticket, Work seen) {
        var attempt = recheck(row);
        var prior = attempt.find(ticket);
        if (prior == null || prior.stage().terminal() || !seen.ticket().equals(ticket)
                || seen.receipt() == null || seen.revision() < prior.revision()) return null;
        if (prior.receipt() != null && !prior.receipt().equals(seen.receipt())) return null;
        // Durable revisions count checkpoint commits. Claiming or cancelling a queued turn
        // can advance its lifecycle without committing another checkpoint.
        if (prior.receipt() != null && prior.revision() == seen.revision() && !prior.equals(seen)
                && seen.stage() != Stage.CANCELLED && seen.stage() != Stage.CANCELLING
                && !(prior.stage() == Stage.ACCEPTED && seen.stage() == Stage.RUNNING)) return null;
        if (attempt.cancelling() && seen.stage().terminal()) seen = seen.cancel();
        if (!prior.equals(seen)) row.save(attempt.replace(seen));
        return attempt.cancelling() && !seen.stage().terminal() && seen.stage() != Stage.CANCELLING
                ? seen.receipt() : null;
    }

    private String inspect(Ticket ticket) throws Unconfirmed {
        boolean cancellationOnly = journal.locked(ticket.request(), row -> recheck(row).cancelling());
        try {
            var observed = runtime.lookup(ticket, cancellationOnly);
            return observed.isEmpty() ? null :
                    journal.locked(ticket.request(), row -> observe(row, ticket, observed.get()));
        } catch (InputChanged mismatch) {
            journal.locked(ticket.request(), row -> {
                if (row.current().find(ticket) != null) stop(row);
                return null;
            });
            return null;
        }
    }

    public void reconcile(Request request) {
        List<Work> jobs = journal.locked(request, row -> recheck(row).jobs());
        for (var work : jobs) {
            Ticket ticket = work.ticket();
            var action = journal.locked(request, row -> claim(row, ticket));
            if (action == Action.SKIP) continue;
            try {
                if (action == Action.SUBMIT) {
                    if (!journal.locked(request, row -> beforeSubmit(row, ticket))) continue;
                    runtime.submit(ticket);
                }
                String receipt = inspect(ticket);
                if (receipt != null) {
                    runtime.cancel(ticket, receipt);
                    inspect(ticket);
                }
            } catch (Unconfirmed unknown) {
                // No terminal evidence. Preserve the claim and keep checking independent children.
            }
        }
    }
}
