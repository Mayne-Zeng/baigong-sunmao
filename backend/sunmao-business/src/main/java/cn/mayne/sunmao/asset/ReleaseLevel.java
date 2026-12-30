package cn.mayne.sunmao.asset;

import java.util.Map;
import java.util.Set;
import static cn.mayne.sunmao.problem.CommonCode.INVALID_INPUT;
import static cn.mayne.sunmao.problem.Problem.require;

/** The caller selects the impact, never the release number. */
final class ReleaseLevel {
    private ReleaseLevel() {}

    static String level(Map<String,Object> input, boolean increment) {
        if (!input.containsKey("changeKind")) return increment ? "feature" : null;
        Object kind = input.get("changeKind");
        require(increment && kind instanceof String && Set.of("major","feature","patch").contains(kind), INVALID_INPUT);
        return (String) kind;
    }

    static String summary(String level) {
        if (level == null) return "首次发布";
        return switch (level) {
            case "major" -> "调整主要结构";
            case "feature" -> "扩展资产内容";
            default -> "修订资产内容";
        };
    }
}
