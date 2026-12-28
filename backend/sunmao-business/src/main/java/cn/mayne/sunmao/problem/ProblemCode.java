package cn.mayne.sunmao.problem;

/** Public, static metadata. Never interpolate a submitted value or an exception message. */
public record ProblemCode(String name, int status, String action, String message) {}
