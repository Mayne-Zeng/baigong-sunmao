package dev.baigong.sunmao.agentscope;

import dev.baigong.sunmao.ai.AgentRuntime;

/** Installed until the Durable runtime is integrated and verified. */
public final class UnavailableAgentScope implements AgentRuntime {
    @Override
    public boolean isAvailable() {
        return false;
    }
}
