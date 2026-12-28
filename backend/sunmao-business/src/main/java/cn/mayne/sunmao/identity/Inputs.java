package cn.mayne.sunmao.identity;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static cn.mayne.sunmao.identity.IdentityCode.*;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static cn.mayne.sunmao.problem.Problem.require;

record Inputs(Map<String, Object> fields) {
    static String uuid() { return UUID.randomUUID().toString(); }

    static String digest(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    void only(String... keys) {
        require(fields.keySet().equals(Set.of(keys)), INVALID_INPUT);
    }

    String text(String key) {
        require(fields.get(key) instanceof String s && !s.isBlank() && s.indexOf(0) < 0, INVALID_INPUT);
        return ((String) fields.get(key)).strip();
    }

    String secret(String key) {
        require(fields.get(key) instanceof String, INVALID_INPUT);
        String value = (String) fields.get(key);
        require(!value.isBlank() && value.length() >= 8
                && value.getBytes(StandardCharsets.UTF_8).length <= 72, PASSWORD_INVALID);
        return value;
    }

    boolean flag(String key) {
        require(fields.get(key) instanceof Boolean, INVALID_INPUT);
        return (Boolean) fields.get(key);
    }

    long number(String key) {
        Object value = fields.get(key);
        require(value instanceof Integer || value instanceof Long, INVALID_INPUT);
        long n = ((Number) value).longValue();
        require(n > 0 && n <= 9007199254740991L, INVALID_INPUT);
        return n;
    }

    String login(boolean registering) {
        String value = text("loginName").toLowerCase(Locale.ROOT);
        require(value.matches("[a-z][a-z0-9_-]{1,32}") && !value.startsWith("ldap-"),
                registering ? LOGIN_NAME_INVALID : INVALID_INPUT);
        return value;
    }

    static String id(String s) {
        require(s != null && s.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,159}"), INVALID_INPUT);
        return s;
    }

    static String ref(String s) {
        require(s != null && s.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"), NOT_FOUND);
        return s;
    }

    static void match(String etag, long version) {
        require(etag != null, IF_MATCH_REQUIRED);
        require(etag.matches("\"[1-9][0-9]*\""), INVALID_INPUT);
        require(etag.equals("\"" + version + "\""), VERSION_CHANGED);
    }

    static void one(int count) { require(count == 1, VERSION_CHANGED); }
}
