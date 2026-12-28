package cn.mayne.sunmao.problemweb;

import java.io.IOException;

import cn.mayne.sunmao.problem.Problem;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

import static cn.mayne.sunmao.problem.CommonCode.*;

/** Runs before CSRF and session filters as well as MVC. Health and streaming payloads have their own formats. */
@Component
@Order(5)
public final class ProblemBoundary extends OncePerRequestFilter {
    private static final System.Logger LOG = System.getLogger(ProblemBoundary.class.getName());

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getServletPath().startsWith("/api/v1/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException {
        try {
            chain.doFilter(request, response);
        } catch (Exception failure) {
            Throwable cause = failure instanceof ServletException ? failure.getCause() : failure;
            if (cause instanceof Problem known) {
                write(response, known);
                return;
            }
            // An unexpected exception does not prove that the command was rolled back.
            Problem safe = new Problem("POST".equals(request.getMethod()) ? RESULT_UNKNOWN : TEMPORARY);
            LOG.log(System.Logger.Level.ERROR, "Unhandled API failure: {0} {1}", safe.code().name(), safe.traceId());
            write(response, safe);
        }
    }

    public static void write(HttpServletResponse response, Problem problem) throws IOException {
        if (response.isCommitted()) return;
        response.resetBuffer();
        response.setStatus(problem.status());
        response.setHeader("Cache-Control", "no-store");
        response.setContentType("application/json");
        response.getOutputStream().write(JsonMapper.shared().writeValueAsBytes(problem.body()));
    }
}
