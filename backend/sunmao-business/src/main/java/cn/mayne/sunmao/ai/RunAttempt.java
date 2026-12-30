package cn.mayne.sunmao.ai;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/** Current, transactionally consistent view of one original request and its detached jobs. */
public record RunAttempt(long number, long version, boolean stopped, List<Work> jobs) {
    /** The basis identifies the frozen input and execution binding, never caller-supplied text. */
    public record Request(long organization, long actor, UUID id, UUID basis) {
        public Request {
            if (organization <= 0 || actor <= 0) throw new IllegalArgumentException();
            Objects.requireNonNull(id);
            Objects.requireNonNull(basis);
        }
    }

    public record Ticket(Request request, UUID run, UUID submission, UUID parent) {
        public Ticket {
            Objects.requireNonNull(request);
            Objects.requireNonNull(run);
            Objects.requireNonNull(submission);
        }
        public static Ticket issue(Request request, UUID parent) {
            return new Ticket(request, UUID.randomUUID(), UUID.randomUUID(), parent);
        }
    }

    public enum Stage {
        QUEUED, CHECKING, ACCEPTED, RUNNING, WAITING, CANCELLING, CANCELLED, FAILED, SUCCEEDED;
        public boolean terminal() {
            return this == CANCELLED || this == FAILED || this == SUCCEEDED;
        }
    }

    public enum State { QUEUED, CHECKING, ACCEPTED, RUNNING, WAITING, STOPPING, STOPPED, FAILED, FINISHED }

    /** A runtime revision is scoped to exactly one receipt. No output body is kept here. */
    public record Work(Ticket ticket, Stage stage, String receipt, long revision, UUID result) {
        public Work {
            Objects.requireNonNull(ticket);
            Objects.requireNonNull(stage);
            boolean local = stage == Stage.QUEUED || stage == Stage.CHECKING;
            if (revision < 0 || (receipt == null && revision != 0)
                    || (receipt != null && (local || receipt.isBlank()))
                    || (receipt == null && !local && stage != Stage.CANCELLED)
                    || (stage == Stage.SUCCEEDED) != (result != null)) throw new IllegalArgumentException();
        }
        static Work queued(Ticket ticket) { return new Work(ticket, Stage.QUEUED, null, 0, null); }
        Work claim() { return new Work(ticket, Stage.CHECKING, null, 0, null); }
        Work cancel() { return new Work(ticket, Stage.CANCELLED, receipt, revision, null); }
    }

    public RunAttempt {
        jobs = List.copyOf(jobs);
        if (number <= 0 || version <= 0 || jobs.isEmpty()) throw new IllegalArgumentException();
        var root = jobs.getFirst().ticket();
        var runs = new HashSet<UUID>();
        var submissions = new HashSet<UUID>();
        for (Work work : jobs) {
            var ticket = work.ticket();
            if (!root.request().equals(ticket.request())
                    || !Objects.equals(ticket.parent(), runs.isEmpty() ? null : root.run())
                    || !runs.add(ticket.run()) || !submissions.add(ticket.submission()))
                throw new IllegalArgumentException("Inconsistent execution coordinates");
        }
    }

    public static RunAttempt first(Request request) {
        return new RunAttempt(1, 1, false, List.of(Work.queued(Ticket.issue(request, null))));
    }

    public Work root() { return jobs.getFirst(); }

    public State state() {
        boolean settled = jobs.stream().allMatch(w -> w.stage().terminal());
        if (stopped || root().stage() == Stage.CANCELLED) return settled ? State.STOPPED : State.STOPPING;
        return switch (root().stage()) {
            case FAILED -> settled ? State.FAILED : State.STOPPING;
            case SUCCEEDED -> settled ? State.FINISHED : State.WAITING;
            case CANCELLING -> State.STOPPING;
            default -> State.valueOf(root().stage().name());
        };
    }

    Work find(Ticket ticket) {
        return jobs.stream().filter(w -> w.ticket().equals(ticket)).findFirst().orElse(null);
    }

    boolean cancelling() {
        return stopped || switch (root().stage()) {
            case FAILED, CANCELLED, CANCELLING -> true;
            default -> false;
        };
    }

    RunAttempt stop() {
        if (stopped || state() == State.FINISHED) return this;
        return new RunAttempt(number, version + 1, true, jobs.stream()
                .map(w -> w.stage() == Stage.QUEUED ? w.cancel() : w).toList());
    }

    RunAttempt replace(Work work) {
        var changed = new ArrayList<>(jobs);
        changed.set(jobs.indexOf(find(work.ticket())), work);
        boolean closed = stopped || work.ticket().parent() == null
                && (work.stage() == Stage.CANCELLING || work.stage() == Stage.CANCELLED);
        return new RunAttempt(number, version + 1, closed, changed);
    }

    RunAttempt attach(Ticket child) {
        if (cancelling() || root().stage().terminal() || root().receipt() == null)
            throw new IllegalStateException("Parent is not active");
        var changed = new ArrayList<>(jobs);
        changed.add(Work.queued(child));
        return new RunAttempt(number, version + 1, false, changed);
    }

    RunAttempt rerun(long expectedVersion) {
        if (stopped || version != expectedVersion || state() != State.FAILED)
            throw new IllegalStateException("Attempt is not eligible for rerun");
        return new RunAttempt(number + 1, version + 1, false,
                List.of(Work.queued(Ticket.issue(root().ticket().request(), null))));
    }
}
