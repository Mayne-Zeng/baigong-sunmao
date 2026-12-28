package cn.mayne.sunmao.problem;

import java.util.Map;
import java.util.UUID;

import static cn.mayne.sunmao.problem.CommonCode.*;

/** One public failure. The trace identifies the attempt, never the command's replay key. */
public final class Problem extends RuntimeException {
    private final ProblemCode code;
    private final String traceId;

    public Problem(ProblemCode code) {
        this(code, UUID.randomUUID().toString());
    }

    private Problem(ProblemCode code, String traceId) {
        super(code.name());
        this.code = code;
        this.traceId = traceId;
    }

    public ProblemCode code() { return code; }
    public int status() { return code.status(); }
    public String traceId() { return traceId; }

    public Map<String, String> body() {
        return Map.of("code", code.name(), "action", code.action(), "message", code.message(), "traceId", traceId);
    }

    public static void require(boolean condition, ProblemCode code) {
        if (!condition) throw new Problem(code);
    }

    public static Problem transactionFailure(RuntimeException failure, boolean committing, String traceId) {
        ProblemCode reason = failure instanceof Problem known ? known.code : committing ? RESULT_UNKNOWN : TEMPORARY;
        if (traceId != null) return new Problem(reason, traceId);
        return failure instanceof Problem known ? known : new Problem(reason);
    }

    /** A failed secondary audit must not turn an uncertain commit into a definite rejection. */
    public Problem auditUnavailable() {
        if (code == RESULT_UNKNOWN || code == HOLD_REQUIRED || code == AUDIT_UNAVAILABLE) return this;
        return new Problem(AUDIT_UNAVAILABLE, traceId);
    }
}
