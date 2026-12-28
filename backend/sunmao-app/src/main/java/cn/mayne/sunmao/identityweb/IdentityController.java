package cn.mayne.sunmao.identityweb;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import cn.mayne.sunmao.identity.IdentityService;
import cn.mayne.sunmao.identity.IdentityService.Browser;
import cn.mayne.sunmao.identity.IdentityService.Request;
import cn.mayne.sunmao.problem.CommonCode;
import cn.mayne.sunmao.problem.Problem;
import cn.mayne.sunmao.problemweb.ProblemBoundary;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseCookie;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import static cn.mayne.sunmao.identityweb.IdentityConfiguration.*;

@RestController
@Profile("identity & !local")
@RequestMapping(PATH)
final class IdentityController {
    private final IdentityService identity;
    private final CookieCsrfTokenRepository csrf;
    private final HttpServletRequest request;
    private final HttpServletResponse response;

    IdentityController(IdentityService identity, CookieCsrfTokenRepository csrf,
                       HttpServletRequest request, HttpServletResponse response) {
        this.identity = identity;
        this.csrf = csrf;
        this.request = request;
        this.response = response;
    }

    private Browser browser() {
        return SessionFilter.browser(request);
    }

    @GetMapping("/session")
    Map<String,Object> session() {
        response.setHeader("X-Sunmao-Identity", "local");
        return identity.session(browser());
    }

    @PostMapping({"/session/login", "/session/password", "/session/logout"})
    Map<String,Object> change(@RequestBody(required = false) Map<String,Object> body) {
        var current = browser();
        var newToken = csrf.generateToken(request);
        var next = new Browser(UUID.randomUUID().toString(), newToken.getToken());
        var fields = body == null ? Map.<String,Object>of() : body;
        String path = request.getServletPath();
        boolean logout = path.endsWith("/logout");
        Map<String,Object> view;
        if (logout) view = identity.logout(current, next.csrf());
        else if (path.endsWith("/login")) view = identity.login(current, next, fields);
        else view = identity.password(current, next, fields);
        csrf.saveToken(newToken, request, response);
        var cookie = ResponseCookie.from(SESSION, logout ? "" : next.token()).path(PATH)
                .sameSite("Strict").httpOnly(true).secure(secure());
        if (logout) cookie.maxAge(Duration.ZERO);
        response.addHeader("Set-Cookie", cookie.build().toString());
        return view;
    }

    private Map<String,Object> call(String op, String target, Map<String,Object> body) {
        var result = identity.handle(browser(), new Request(op, target, request.getHeader("Idempotency-Key"),
                request.getHeader("If-Match"), body));
        if (result.containsKey("seq")) response.setHeader("ETag", "\"" + result.get("seq") + "\"");
        return result;
    }

    @GetMapping({"/intakes", "/products"})
    Map<String,Object> catalog() {
        return call(request.getServletPath().endsWith("/intakes") ? "intakes" : "products", null, Map.of());
    }

    @GetMapping("/{kind:intakes|products|editions|releases}/{id}")
    Map<String,Object> resource(@PathVariable String kind, @PathVariable String id) {
        return call(switch (kind) {
            case "intakes" -> "readIntake";
            case "products" -> "product";
            case "editions" -> "edition";
            case "releases" -> "release";
            default -> throw new Problem(CommonCode.NOT_FOUND);
        }, id, Map.of());
    }

    @GetMapping("/releases/{id}/manifest")
    Map<String,Object> manifest(@PathVariable String id) { return call("manifest", id, Map.of()); }

    @GetMapping("/products/{id}/members")
    Map<String,Object> members(@PathVariable String id) { return call("productMembers", id, Map.of()); }

    @PostMapping({"/intakes", "/products"})
    Map<String,Object> start(@RequestBody Map<String,Object> body) {
        return call(request.getServletPath().endsWith("/intakes") ? "startIntake" : "createProduct", null, body);
    }

    @PostMapping("/intakes/{id}")
    Map<String,Object> editNote(@PathVariable String id, @RequestBody Map<String,Object> body) {
        return call("editIntake", id, body);
    }

    @PostMapping("/products/{id}")
    Map<String,Object> editProfile(@PathVariable String id, @RequestBody Map<String,Object> body) {
        return call("editProduct", id, body);
    }

    @PostMapping("/products/{id}/{action:members|leave|handover|editions}")
    Map<String,Object> updateProduct(@PathVariable String id, @PathVariable String action,
                                     @RequestBody Map<String,Object> body) {
        return call(switch (action) {
            case "members" -> "setMember";
            case "leave" -> "leaveProduct";
            case "handover" -> "handover";
            case "editions" -> "createEdition";
            default -> throw new Problem(CommonCode.NOT_FOUND);
        }, id, body);
    }

    @PostMapping("/editions/{id}/capabilities")
    Map<String,Object> definitions(@PathVariable String id, @RequestBody Map<String,Object> body) {
        return call("maintainProduct", id, body);
    }

    @GetMapping("/people/{person}")
    Map<String,Object> account(@PathVariable String person) { return call("account", person, Map.of()); }

    @GetMapping("/audit/{id}")
    Map<String,Object> audit(@PathVariable String id) { return call("audit", null, Map.of("auditId", id)); }

    @GetMapping("/login-policy")
    Map<String,Object> policy() { return call("policy", null, Map.of()); }

    @GetMapping("/identity/{view:context|work}")
    Map<String,Object> view(@PathVariable String view) { return call(view, null, Map.of()); }

    @PostMapping("/people/{person}/{action:roles|actions|edit|remove}")
    Map<String,Object> manage(@PathVariable String person, @PathVariable String action,
                              @RequestBody Map<String,Object> body) {
        return call(switch (action) {
            case "roles" -> "grantRole";
            case "actions" -> "manageAccount";
            case "edit" -> "editAccount";
            case "remove" -> "deleteAccount";
            default -> throw new Problem(CommonCode.NOT_FOUND);
        }, person, body);
    }

    @PostMapping("/people")
    Map<String,Object> create(@RequestBody Map<String,Object> body) { return call("createAccount", null, body); }

    @PostMapping("/commands/lookup")
    Map<String,Object> lookup(@RequestBody Map<String,Object> body) { return call("commandResult", null, body); }

    @PostMapping("/restrictions")
    Map<String,Object> restrict(@RequestBody Map<String,Object> body) { return call("restrict", null, body); }

    @PostMapping("/login-policy")
    Map<String,Object> setPolicy(@RequestBody Map<String,Object> body) { return call("setPolicy", null, body); }

    @PostMapping("/identity/decisions")
    Map<String,Object> decide(@RequestBody Map<String,Object> body) { return call("decide", null, body); }

    @PostMapping("/identity/workspace")
    Map<String,Object> configure(@RequestBody Map<String,Object> body) { return call("workspaceConfig", null, body); }

    @GetMapping(value="/session/events", produces="text/event-stream")
    SseEmitter events() {
        Browser current = browser();
        var probe = new Request("context", null, null, null, Map.of());
        var initial = identity.handle(current, probe).get("actor");
        var stream = new SseEmitter(60000L);
        Thread worker = Thread.ofVirtual().unstarted(() -> {
            try {
                while (initial.equals(identity.handle(current, probe).get("actor"))) {
                    stream.send(SseEmitter.event().comment("active"));
                    Thread.sleep(1000);
                }
            } catch (InterruptedException stopped) {
                Thread.currentThread().interrupt();
            } catch (Problem | java.io.IOException unavailable) {
                // No event payload survives a change of permission or loss of connectivity.
            } finally {
                stream.complete();
            }
        });
        stream.onCompletion(worker::interrupt);
        stream.onTimeout(worker::interrupt);
        worker.start();
        return stream;
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    void invalid() throws java.io.IOException {
        try {
            identity.rejected("input", CommonCode.INVALID_INPUT);
        } catch (Problem failure) {
            ProblemBoundary.write(response, failure);
        }
    }
}
