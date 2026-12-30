package cn.mayne.sunmao.agentscope;

import java.util.Optional;
import java.util.UUID;

import cn.mayne.sunmao.ai.RunAttempt.*;
import cn.mayne.sunmao.ai.RunRecovery;
import cn.mayne.sunmao.ai.RunRecovery.InputChanged;
import cn.mayne.sunmao.ai.RunRecovery.RuntimePort;
import io.agentscope.durable.DurableJson;
import io.agentscope.durable.DurableTypes.Frame;
import cn.mayne.sunmao.ai.RunRecovery.Unconfirmed;
import io.agentscope.durable.DurableException;
import io.agentscope.durable.DurableMessages.Input;
import io.agentscope.durable.DurableRuntime;
import io.agentscope.durable.DurableTypes.SessionKey;
import io.agentscope.durable.DurableTypes.TurnView;

/** Compiled only against the pinned 2.1 candidate. One independent task per Durable session. */
public final class DurableTurns implements RuntimePort {
    public interface Binding {
        Input input(Ticket ticket) throws Unconfirmed;
        /** Validate the frozen output and return only its business reference. */
        UUID result(Ticket ticket, TurnView turn) throws Unconfirmed;
    }

    private final DurableRuntime runtime;
    private final String definition;
    private final Binding binding;

    public DurableTurns(DurableRuntime runtime, String definition, Binding binding) {
        this.runtime = runtime;
        this.definition = definition;
        this.binding = binding;
    }

    public static SessionKey session(Ticket ticket) {
        Request owner = ticket.request();
        return new SessionKey("sunmao." + owner.organization() + "." + owner.actor(),
                owner.id() + "." + owner.basis() + "." + ticket.run());
    }

    /** The framework supports editing a queued input under the original admission.
     * Never run a replacement payload, extra signal or a different turn on the same thread. */
    public boolean mayExecute(RunRecovery worker, Ticket ticket, Frame frame) throws Unconfirmed {
        var turn = frame.turn();
        if (!session(ticket).equals(turn.thread().session()) || turn.inputRevision() != 0
                || turn.cancellationRequested() || !frame.signals().isEmpty()
                || !worker.mayExecute(ticket)) return false;
        var thread = runtime.getSession(session(ticket)).mainThread().key();
        var admission = runtime.backend().admission(thread, ticket.submission().toString());
        return admission.isPresent() && thread.equals(turn.thread()) && thread.equals(admission.get().thread())
                && ticket.submission().toString().equals(admission.get().requestId())
                && turn.turnId().equals(admission.get().turnId())
                && DurableJson.value(binding.input(ticket)).equals(frame.input())
                && worker.mayExecute(ticket);
    }

    @Override public void submit(Ticket ticket) throws Unconfirmed {
        try {
            var input = binding.input(ticket);
            var session = runtime.createSession(session(ticket), definition);
            session.submit(ticket.submission().toString(), input);
        } catch (DurableException ex) {
            throw new Unconfirmed(ex);
        }
    }

    @Override public Optional<Work> lookup(Ticket ticket, boolean cancellationOnly) throws Unconfirmed, InputChanged {
        try {
            var thread = runtime.getSession(session(ticket)).mainThread().key();
            var key = ticket.submission().toString();
            var admission = runtime.backend().admission(thread, key);
            if (admission.isEmpty()) return Optional.empty();
            var receipt = admission.get();
            if (!thread.equals(receipt.thread()) || !key.equals(receipt.requestId()))
                throw new Unconfirmed(null);
            var turn = runtime.backend().turn(thread, receipt.turnId());
            if (!turn.thread().equals(thread) || !turn.turnId().equals(receipt.turnId()))
                throw new Unconfirmed(null);
            if (!cancellationOnly && turn.inputRevision() != 0) throw new InputChanged();
            Stage stage = switch (turn.status()) {
                case QUEUED -> Stage.ACCEPTED;
                case RUNNING -> Stage.RUNNING;
                case WAITING, PAUSED, PAUSING -> Stage.WAITING;
                case CANCELLING -> Stage.CANCELLING;
                case CANCELLED -> Stage.CANCELLED;
                case FAILED -> Stage.FAILED;
                case SUCCEEDED -> cancellationOnly ? Stage.CANCELLED : Stage.SUCCEEDED;
                // A converted message belongs to a different turn. It cannot authorize a rerun.
                case CONVERTED -> throw new Unconfirmed(null);
            };
            UUID result = stage == Stage.SUCCEEDED ? binding.result(ticket, turn) : null;
            return Optional.of(new Work(ticket, stage, turn.turnId(), turn.revision(), result));
        } catch (DurableException ex) {
            throw new Unconfirmed(ex);
        }
    }

    @Override public void cancel(Ticket ticket, String receipt) throws Unconfirmed {
        try {
            var thread = runtime.getSession(session(ticket)).mainThread();
            var admission = runtime.backend().admission(thread.key(), ticket.submission().toString());
            if (admission.isEmpty() || !receipt.equals(admission.get().turnId())
                    || !thread.key().equals(admission.get().thread())
                    || !ticket.submission().toString().equals(admission.get().requestId()))
                throw new Unconfirmed(null);
            thread.getTurn(receipt).cancel("cancel-" + ticket.submission());
        } catch (DurableException ex) {
            throw new Unconfirmed(ex);
        }
    }
}
