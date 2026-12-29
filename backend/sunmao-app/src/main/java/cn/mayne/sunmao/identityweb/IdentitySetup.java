package cn.mayne.sunmao.identityweb;

import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;

import cn.mayne.sunmao.identity.IdentityService;
import cn.mayne.sunmao.product.ProductWorkspace;
import cn.mayne.sunmao.asset.AssetStorage;
import cn.mayne.sunmao.asset.LocalVolume;
import org.flywaydb.core.Flyway;
import org.postgresql.ds.PGSimpleDataSource;

/** Offline administration. Never invoked by a web request or on application startup. */
public final class IdentitySetup {
    private IdentitySetup() {}

    static String required(String key) {
        String value = System.getenv("SUNMAO_" + key);
        if (value == null || value.isBlank()) throw new IllegalStateException("Missing SUNMAO_" + key);
        return value;
    }

    static PGSimpleDataSource source(boolean migration) {
        var data = new PGSimpleDataSource();
        data.setServerNames(new String[]{"127.0.0.1"});
        data.setPortNumbers(new int[]{Integer.parseInt(required("IDENTITY_PORT"))});
        data.setDatabaseName(required("IDENTITY_DB"));
        data.setUser(migration ? required("MIGRATOR") : "sunmao_identity");
        data.setPassword(required(migration ? "MIGRATOR_PASSWORD" : "IDENTITY_PASSWORD"));
        data.setConnectTimeout(3);
        data.setSocketTimeout(15);
        data.setLogServerErrorDetail(false);
        if (!migration) data.setCurrentSchema("iam,pg_catalog");
        return data;
    }

    static IdentityService service() {
        return service(false);
    }

    private static LocalVolume volume(String prefix) {
        if (System.getenv("SUNMAO_"+prefix+"_DIR")==null) return null;
        var volume=new LocalVolume(required(prefix+"_DIR"),required(prefix+"_SOURCE"),required(prefix+"_ID"));
        try { volume.check(); }
        catch (cn.mayne.sunmao.problem.Problem offline) {
            System.getLogger("sunmao").log(System.Logger.Level.WARNING,"Asset volume unavailable: {0}",prefix);
        }
        return volume;
    }

    private static IdentityService service(boolean offlineReview) {
        var data = source(offlineReview);
        data.setCurrentSchema("iam,pg_catalog");
        return new IdentityService(data, Path.of(required("IDENTITY_DIR")),
                UUID.fromString(required("DEPLOYMENT")), Long.parseLong(required("ORG")), new ProductWorkspace(
                        new AssetStorage(volume("ASSET"),volume("REPLICA"))));
    }

    public static void run(String command) {
        switch (command) {
            case "identity-migrate", "identity-validate" -> {
                var flyway = Flyway.configure().dataSource(source(true)).cleanDisabled(true).load();
                if (command.equals("identity-migrate")) flyway.migrate();
                flyway.validate();
            }
            case "identity-resolve" -> service(true).resolve(required("HOLD_REF"), required("REVIEW_REF"),
                    required("REVIEW_LOGIN"), required("REVIEW_PASSWORD"));
            case "identity-init" -> service().bootstrap(Map.of(
                    "operator", required("OPERATOR"), "loginName", required("INITIAL_LOGIN"),
                    "displayName", required("INITIAL_NAME"), "initialPassword", required("INITIAL_PASSWORD")));
            default -> throw new IllegalArgumentException("Unknown identity command");
        }
    }
}
