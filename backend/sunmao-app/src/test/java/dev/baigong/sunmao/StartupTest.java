package dev.baigong.sunmao;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class StartupTest {
    @Value("${local.server.port}")
    int port;
    private final HttpClient http = HttpClient.newHttpClient();

    private HttpResponse<String> get(String path) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).build();
        return http.send(request, HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void noImplicitConnectionsOrBusinessEndpoints() throws Exception {
        var live = get("/internal/health/live");
        assertThat(live.statusCode()).isEqualTo(200);
        assertThat(live.body()).isEqualTo("{\"status\":\"UP\"}");
        var ready = get("/internal/health/ready");
        assertThat(ready.statusCode()).isEqualTo(503);
        assertThat(ready.headers().firstValue("Cache-Control")).contains("no-store");
        assertThat(ready.body()).isEqualTo("{\"status\":\"UNCONFIGURED\",\"assistant\":\"UNAVAILABLE\"}");
        for (String path : new String[]{"/api/v1/products", "/api/v1/session", "/actuator", "/login", "/mcp"}) {
            assertThat(get(path).statusCode()).as(path).isEqualTo(404);
        }
    }
}
