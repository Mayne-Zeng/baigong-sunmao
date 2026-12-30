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

    @GetMapping("/assets")
    Map<String,Object> assets(@RequestParam(defaultValue="workspace") String filterRef) {
        return call("assets",null,Map.of("filterRef",filterRef));
    }

    @GetMapping("/assets/{id}")
    Map<String,Object> asset(@PathVariable String id,@RequestParam(required=false) String revision) {
        return call("asset",id,revision==null ? Map.of() : Map.of("revision",revision));
    }

    @GetMapping({"/assets/{id}/revisions/{number}", "/assets/{id}/revisions/{number}/original"})
    Map<String,Object> revision(@PathVariable String id,@PathVariable String number) {
        return call(request.getServletPath().endsWith("/original") ? "readOriginal" : "revision",id,Map.of("revision",number));
    }

    @GetMapping({"/files/{id}", "/files/{id}/content"})
    Map<String,Object> file(@PathVariable String id,@RequestParam(defaultValue="") String assetId,
                            @RequestParam(defaultValue="") String revision,@RequestParam(defaultValue="0") String offset) {
        return call(request.getServletPath().endsWith("/content") ? "fileContent" : "readFile",id,
                Map.of("assetId",assetId,"revision",revision,"offset",offset));
    }

    @GetMapping("/library")
    Map<String,Object> library() { return call("library",null,Map.of()); }
    @GetMapping("/library/sources")
    Map<String,Object> sources() { return call("sources",null,Map.of()); }
    @GetMapping("/library/sources/{id}")
    Map<String,Object> source(@PathVariable String id,@RequestParam(defaultValue="false") boolean unpack) {
        return call("source",id,Map.of("unpack",unpack));
    }
    @GetMapping("/library/{id}")
    Map<String,Object> personal(@PathVariable String id) { return call("personal",id,Map.of()); }
    @GetMapping("/library/{id}/points/{key}")
    Map<String,Object> point(@PathVariable String id,@PathVariable String key) {
        return call("point",id,Map.of("key",key));
    }
    @PostMapping("/library/sources")
    Map<String,Object> receiveSource(@RequestBody Map<String,Object> body) { return call("receiveSource",null,body); }
    @PostMapping("/library")
    Map<String,Object> createPersonal(@RequestBody Map<String,Object> body) { return call("createPersonal",null,body); }
    @PostMapping("/library/{id}/points")
    Map<String,Object> savePersonal(@PathVariable String id,@RequestBody Map<String,Object> body) {
        return call("savePersonal",id,body);
    }
    @PostMapping("/library/{id}/copies")
    Map<String,Object> copyPersonal(@PathVariable String id,@RequestBody Map<String,Object> body) {
        return call("copyPersonal",id,body);
    }

    @PostMapping(value="/files",consumes="application/octet-stream")
    Map<String,Object> stage(@RequestParam String productId,@RequestParam String assetId) throws java.io.IOException {
        var bytes=request.getInputStream().readNBytes(4194305);
        String text=new String(bytes,java.nio.charset.StandardCharsets.UTF_8);
        if (!java.util.Arrays.equals(bytes,text.getBytes(java.nio.charset.StandardCharsets.UTF_8))) text="";
        return call("stageFile",null,Map.of("productId",productId,"assetId",assetId,"content",text));
    }

    @PostMapping({"/assets","/assets/search","/asset-manifests","/external-assets/resolve"})
    Map<String,Object> assetCommand(@RequestBody Map<String,Object> body) {
        return switch (request.getServletPath().substring(PATH.length())) {
            case "/assets" -> call("registerAsset",null,body);
            case "/assets/search" -> call("searchAssets",null,body);
            case "/asset-manifests" -> call("prepareManifest",null,body);
            default -> call("lookupExternal",String.valueOf(body.get("assetId")),body);
        };
    }

    @PostMapping("/assets/{id}/{action:drafts|revisions|locations}")
    Map<String,Object> revise(@PathVariable String id,@PathVariable String action,@RequestBody Map<String,Object> body) {
        return call(switch (action) {
            case "drafts" -> "newAssetDraft";
            case "revisions" -> "revise";
            default -> "addLocation";
        },id,body);
    }

    @GetMapping("/asset-drafts/{id}")
    Map<String,Object> assetDraft(@PathVariable String id) { return call("assetDraft",id,Map.of()); }

    @PostMapping("/asset-drafts/{id}")
    Map<String,Object> saveDraft(@PathVariable String id,@RequestBody Map<String,Object> body) {
        return call("editAssetDraft",id,body);
    }

    @PostMapping("/products/{id}/public-assets")
    Map<String,Object> listPublic(@PathVariable String id,@RequestBody Map<String,Object> body) {
        return call("listPublic",id,body);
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
