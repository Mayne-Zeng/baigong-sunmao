package dev.baigong.sunmao.ai;

/** A capability check never submits work or contacts a model. */
public interface AgentRuntime {
    boolean isAvailable();
}
