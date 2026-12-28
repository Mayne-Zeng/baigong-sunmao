package cn.mayne.sunmao.identity;

import java.util.Map;
import java.util.UUID;

public final class Problem extends RuntimeException {
    public enum Code {
        INVALID_INPUT(400, "edit", "输入内容不完整"),
        SESSION_REQUIRED(401, "login", "会话不可用"),
        ACCESS_DENIED(403, "stop", "此操作未获授权"),
        CSRF_INVALID(403, "refresh", "操作凭证失效"),
        ENTRY_CLOSED(403, "login", "入口当前不可用"),
        NOT_FOUND(404, "stop", "当前无法访问"),
        KEY_CONFLICT(409, "reconcile", "同一命令内容不一致"),
        DUPLICATE(409, "reconcile", "已有相同业务对象"),
        BASIS_CHANGED(409, "recheck", "权限或证据已变化"),
        CREDENTIAL_CHANGED(409, "login", "凭据状态已变化"),
        VERSION_CHANGED(412, "compare", "内容已被修改"),
        IF_MATCH_REQUIRED(428, "refresh", "缺少修改依据"),
        TEMPORARY(503, "wait", "依赖暂不可用"),
        RESULT_UNKNOWN(503, "lookup", "本次提交结果待核"),
        AUDIT_UNAVAILABLE(503, "stop", "暂不能完成必要留痕"),
        HOLD_REQUIRED(503, "block", "限制操作尚未核实");

        final int status;
        final String action;
        final String message;
        Code(int status, String action, String message) {
            this.status = status;
            this.action = action;
            this.message = message;
        }
    }

    final Code code;
    String trace = UUID.randomUUID().toString();

    public Problem(Code code) {
        super(code.name());
        this.code = code;
    }

    public int status() { return code.status; }

    public Map<String, String> body() {
        return Map.of("code", code.name(), "action", code.action, "message", code.message, "traceId", trace);
    }

    static void require(boolean condition, Code code) {
        if (!condition) throw new Problem(code);
    }
}
