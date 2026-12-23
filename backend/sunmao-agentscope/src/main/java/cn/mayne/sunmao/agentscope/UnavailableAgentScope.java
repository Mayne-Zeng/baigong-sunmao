package cn.mayne.sunmao.agentscope;

import cn.mayne.sunmao.ai.AgentRuntime;

/** Installed until the Durable runtime is integrated and verified. */
public final class UnavailableAgentScope implements AgentRuntime {
    @Override
    public boolean isAvailable() {
        return false;
    }
}
