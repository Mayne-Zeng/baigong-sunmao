package cn.mayne.sunmao.identityweb;

import cn.mayne.sunmao.identity.IdentityService;
import cn.mayne.sunmao.identity.Problem;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;

@Configuration(proxyBeanMethods = false)
@Profile("identity & !local")
class IdentityConfiguration {
    static final String PATH = "/api/v1";
    static final String SESSION = "SUNMAO_ID";
    static boolean secure() {
        return !"true".equals(System.getenv("SUNMAO_LOOPBACK_HTTP"));
    }

    @Bean
    IdentityService identityService() {
        IdentityService service = IdentitySetup.service();
        if (!service.ready()) throw new IllegalStateException("Identity initialization required");
        return service;
    }

    @Bean
    CookieCsrfTokenRepository csrfRepository() {
        var repository = new CookieCsrfTokenRepository();
        repository.setCookieName("SUNMAO_CSRF");
        repository.setCookiePath(PATH);
        repository.setHeaderName("X-CSRF-TOKEN");
        repository.setCookieCustomizer(builder -> builder.httpOnly(true).sameSite("Strict").secure(secure()));
        return repository;
    }

    @Bean
    FilterRegistrationBean<CsrfFilter> csrf(CookieCsrfTokenRepository repository, IdentityService identity) {
        var filter = new CsrfFilter(repository);
        filter.setRequestHandler(new CsrfTokenRequestAttributeHandler() {
            @Override public String resolveCsrfTokenValue(HttpServletRequest request, CsrfToken token) {
                return request.getHeader(token.getHeaderName());
            }
        });
        filter.setAccessDeniedHandler((request, response, failure) -> {
            try {
                identity.rejected("csrf", Problem.Code.CSRF_INVALID);
            } catch (Problem p) {
                SessionFilter.error(response, p);
            }
        });
        var bean = new FilterRegistrationBean<>(filter);
        bean.setOrder(10);
        bean.addUrlPatterns(PATH + "/*");
        bean.setAsyncSupported(true);
        return bean;
    }

    @Bean
    FilterRegistrationBean<SessionFilter> sessions(IdentityService identity) {
        var bean = new FilterRegistrationBean<>(new SessionFilter(identity));
        bean.setOrder(20);
        bean.addUrlPatterns(PATH + "/*");
        bean.setAsyncSupported(true);
        return bean;
    }
}
