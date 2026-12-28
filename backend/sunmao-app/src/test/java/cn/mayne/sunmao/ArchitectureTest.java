package cn.mayne.sunmao;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

import static org.assertj.core.api.Assertions.assertThat;

class ArchitectureTest {
    @Test
    void allDomainsParticipateInBoundaryChecks() {
        var modules = ApplicationModules.of(SunmaoApplication.class);
        for (String name : new String[]{"product", "asset", "edition", "project", "evolution",
                                       "ai", "agentscope", "health", "problem", "problemweb", "identity", "identityweb"}) {
            assertThat(modules.getModuleByName(name)).as(name).isPresent();
        }
        modules.verify();
    }
}
