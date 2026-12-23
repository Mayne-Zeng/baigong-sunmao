package cn.mayne.sunmao;

import cn.mayne.sunmao.agentscope.UnavailableAgentScope;
import cn.mayne.sunmao.ai.AgentRuntime;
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
