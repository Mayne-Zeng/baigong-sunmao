package cn.mayne.sunmao.problemweb;

import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;

import cn.mayne.sunmao.problem.Problem;
import jakarta.servlet.ServletException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.json.JsonMapper;

import static cn.mayne.sunmao.identity.IdentityCode.PASSWORD_REUSED;
import static cn.mayne.sunmao.problem.CommonCode.*;
import static org.assertj.core.api.Assertions.assertThat;

@ExtendWith(OutputCaptureExtension.class)
class ProblemBoundaryTest {
    private static final String MARKER = "private-test-marker";

    private MockHttpServletResponse failure(String method, Exception thrown, boolean committed) throws Exception {
        var request = new MockHttpServletRequest(method, "/api/v1/example");
        request.setServletPath("/api/v1/example");
        request.setContent(MARKER.getBytes());
        var response = new MockHttpServletResponse();
        new ProblemBoundary().doFilter(request, response, (req, res) -> {
            if (committed) {
                res.getOutputStream().write("stream".getBytes());
                res.flushBuffer();
            }
            throw new ServletException(thrown);
        });
        return response;
    }

    @Test
    void desensitizesUnknownErrorsAndKeepsCommittedResponsesIntact(CapturedOutput output) throws Exception {
        var thrown = new IllegalStateException(MARKER);
        for (String method : new String[]{"GET", "POST"}) {
            var response = failure(method, thrown, false);
            assertThat(response.getStatus()).isEqualTo(503);
            assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
            String json = response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
            assertThat(json).doesNotContain(MARKER);
            var body = JsonMapper.shared().readValue(json, Map.class);
            assertThat(body.keySet()).containsExactlyInAnyOrder("code", "action", "message", "traceId");
            assertThat(body.get("code")).isEqualTo(method.equals("POST") ? "RESULT_UNKNOWN" : "TEMPORARY");
            assertThat(output.getAll()).contains((String)body.get("traceId")).doesNotContain(MARKER);
        }
        assertThat(failure("POST", thrown, true).getContentAsString()).isEqualTo("stream");
    }

    @Test
    void preservesTypedFailures() throws Exception {
        Problem problem = new Problem(PASSWORD_REUSED);
        var response = failure("POST", problem, false);
        assertThat(response.getStatus()).isEqualTo(422);
        assertThat(JsonMapper.shared().readValue(response.getContentAsByteArray(), Map.class)).isEqualTo(problem.body());
    }

    @Test
    void auditFailureDoesNotEraseCommitUncertaintyOrRestriction() {
        var raw = new IllegalStateException(MARKER);
        String id = UUID.randomUUID().toString();
        var rollback = Problem.transactionFailure(raw, false, id);
        assertThat(rollback.code()).isEqualTo(TEMPORARY);
        assertThat(rollback.auditUnavailable().code()).isEqualTo(AUDIT_UNAVAILABLE);
        assertThat(rollback.auditUnavailable().traceId()).isEqualTo(id);
        var unknown = Problem.transactionFailure(raw, true, id).auditUnavailable();
        assertThat(unknown.code()).isEqualTo(RESULT_UNKNOWN);
        assertThat(unknown.body()).containsEntry("action","lookup").containsEntry("traceId",id);
        assertThat(Problem.transactionFailure(new Problem(HOLD_REQUIRED), true, id).auditUnavailable().code())
                .isEqualTo(HOLD_REQUIRED);
        assertThat(IntStream.range(0, 100).parallel().mapToObj(i -> new Problem(INVALID_INPUT).traceId())
                .distinct().count()).isEqualTo(100);
    }
}
