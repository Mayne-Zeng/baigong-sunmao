package dev.baigong.sunmao;

import dev.baigong.sunmao.agentscope.UnavailableAgentScope;
import dev.baigong.sunmao.ai.AgentRuntime;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
public class SunmaoApplication {
    public static void main(String[] args) {
        SpringApplication.run(SunmaoApplication.class, args);
    }

    @Bean
    AgentRuntime agentRuntime() {
        return new UnavailableAgentScope();
    }
}
