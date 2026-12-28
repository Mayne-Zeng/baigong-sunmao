package cn.mayne.sunmao.identity;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.postgresql.ds.PGSimpleDataSource;

import static cn.mayne.sunmao.identity.IdentityService.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

// Run only via dev/verify-identity.py, with a fresh organization and a private deployment directory.
class IdentityIT {
    private static String uuid() { return UUID.randomUUID().toString(); }
    private static Browser client() { return new Browser(uuid(), uuid()); }
    private static Request request(String op, String target, int seq, Map<String,Object> body) {
        return new Request(op, target, uuid(), "\"" + seq + "\"", body);
    }

    @Test
    void changedEntryBetweenCommitAndIssueDoesNotRestoreOldSession(@TempDir Path root) throws Exception {
        var db = new PGSimpleDataSource();
        db.setServerNames(new String[]{"127.0.0.1"});
        db.setPortNumbers(new int[]{Integer.parseInt(System.getenv("SUNMAO_IDENTITY_PORT"))});
        db.setDatabaseName(System.getenv("SUNMAO_IDENTITY_DB"));
        db.setCurrentSchema("iam,pg_catalog");
        db.setUser("sunmao_identity");
        db.setPassword(System.getenv("SUNMAO_IDENTITY_PASSWORD"));
        var deployment = UUID.randomUUID();
        Files.writeString(root.resolve("permit"), deployment.toString());
        var service = new IdentityService(db, root, deployment, 92);
        String password = uuid();
        service.bootstrap(Map.of("loginName","lead","operator","test-operator","displayName","Lead",
                "initialPassword",password));
        Browser first = client(), admin = client();
        service.login(client(), first, Map.of("method","personal","loginName","lead","password",password));
        service.password(first, admin, Map.of("newPassword",uuid()));
        String temporary = uuid();
        var account = service.handle(admin, request("createAccount", null, 1,
                Map.of("loginName","testuser","displayName","User","ownerRef","test-person",
                        "kind","preset","initialPassword",temporary)));
        String person = (String)account.get("id");
        class Admin {
            Object decide(String target, String action, String area, int seq) {
                return service.handle(admin, request("decide", null, seq,
                        Map.of("target",target,"seq",seq,"purpose",action,"scope",area,"reason","IT"))).get("ref");
            }
            void policy(boolean open, int seq) {
                var ref = decide("policy", open ? "open" : "close", "workspace", seq);
                service.handle(admin, request("setPolicy", null, seq, Map.of("decisionRef",ref,"presetEnabled",open)));
            }
            Object grant(String scope, int seq) {
                Object ref = decide(person, "writer", scope, seq);
                service.handle(admin, request("grantRole", person, seq,
                        Map.of("basisId",ref,"scopeRef",scope,"roleKey","writer")));
                return ref;
            }
        }
        var manager = new Admin();
        manager.policy(true, 1);
        var other = new IdentityService(db, root, deployment, 92, () -> {
            manager.policy(false, 2);
            manager.policy(true, 3);
        });
        Browser change = client(), stale = client(), fresh = client();
        service.login(client(), change, Map.of("method","preset","loginName","testuser","password",temporary));
        String changed = uuid();
        var failure = assertThrows(Problem.class, () -> other.password(change, stale, Map.of("newPassword", changed)));
        assertThat(failure.code).isEqualTo(Problem.Code.ENTRY_CLOSED);
        assertThat(service.session(stale).get("state")).isEqualTo("anonymous");
        service.login(client(), fresh, Map.of("method","preset","loginName","testuser","password",changed));
        Object basis = manager.grant("project-a", 2);
        manager.grant("project-b", 3);
        manager.policy(false, 4);
        assertThat(other.session(fresh).get("state")).isEqualTo("anonymous");
        assertThat(other.session(admin).get("state")).isEqualTo("authenticated");
        assertThat(other.allows(person, "project-a", "writer")).isTrue();
        assertThat(other.allows(person, "project-a", "admin")).isFalse();
        assertThat(other.allows((String)service.session(admin).get("personId"), "project-a", "writer")).isFalse();
        Object reason = manager.decide(person, "revoke-" + basis, "project-a", 4);
        service.handle(admin, request("restrict", null, 4, Map.of("reasonRef",reason,"basisId",basis,"confirmed",true)));
        assertThat(other.allows(person, "project-a", "writer")).isFalse();
        assertThat(other.allows(person, "project-b", "writer")).isTrue();
        Object approval = manager.decide(person, "disable", "workspace", 5);
        service.handle(admin, request("manageAccount", person, 5, Map.of("action","disable","approvalRef",approval)));
        assertThat(other.allows(person, "project-b", "writer")).isFalse();
    }
}
