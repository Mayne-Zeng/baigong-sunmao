package dev.baigong.sunmao.health;

import dev.baigong.sunmao.ai.AgentRuntime;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/internal/health")
final class HealthController {
    private final DependencyProbe dependencies;
    private final AgentRuntime agent;

    HealthController(DependencyProbe dependencies, AgentRuntime agent) {
        this.dependencies = dependencies;
        this.agent = agent;
    }

    @GetMapping("/live")
    ResponseEntity<Liveness> live() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Liveness("UP"));
    }

    @GetMapping("/ready")
    ResponseEntity<Readiness> ready() {
        var state = dependencies.check();
        var body = new Readiness(state, agent.isAvailable() ? "AVAILABLE" : "UNAVAILABLE");
        return ResponseEntity.status(state == DependencyProbe.State.UP ? 200 : 503)
                .cacheControl(CacheControl.noStore()).body(body);
    }

    record Liveness(String status) {}
    record Readiness(DependencyProbe.State status, String assistant) {}
}
