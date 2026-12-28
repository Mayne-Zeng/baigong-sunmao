package cn.mayne.sunmao.identityweb;

import java.io.IOException;
import java.util.List;

import cn.mayne.sunmao.identity.IdentityService;
import cn.mayne.sunmao.identity.Problem;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.WebUtils;
import tools.jackson.databind.json.JsonMapper;

import static cn.mayne.sunmao.identityweb.IdentityConfiguration.*;

/** Request-local authentication only. The use case verifies the session again under its write lock. */
final class SessionFilter extends OncePerRequestFilter {
    private final IdentityService identity;

    SessionFilter(IdentityService identity) {
        this.identity = identity;
    }

    static IdentityService.Browser browser(HttpServletRequest request) {
        var token = (CsrfToken)request.getAttribute(CsrfToken.class.getName());
        var cookie = WebUtils.getCookie(request, SESSION);
        return new IdentityService.Browser(cookie == null ? null : cookie.getValue(), token.getToken());
    }

    static void error(HttpServletResponse response, Problem p) throws IOException {
        response.setStatus(p.status());
        response.setHeader("Cache-Control", "no-store");
        response.setContentType("application/json");
        response.getOutputStream().write(JsonMapper.shared().writeValueAsBytes(p.body()));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        response.setHeader("Cache-Control", "no-store");
        String path = request.getServletPath();
        if (path.equals(PATH + "/session") || path.equals(PATH + "/session/login")) {
            chain.doFilter(request, response);
            return;
        }
        boolean changing = path.equals(PATH + "/session/password") || path.equals(PATH + "/session/logout");
        try {
            var person = identity.principal(browser(request), changing);
            var context = SecurityContextHolder.createEmptyContext();
            context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(person, null,
                    List.of(new SimpleGrantedAuthority(changing ? "session.change" : "session.read"))));
            SecurityContextHolder.setContext(context);
            chain.doFilter(request, response);
        } catch (Problem failure) {
            error(response, failure);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
