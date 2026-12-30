package cn.mayne.sunmao.identity;

import java.util.Map;
import cn.mayne.sunmao.identity.IdentityService.Request;

/** Installed by the application. All callbacks run after locking the organization checkpoint. */
public interface WorkspaceDomain {
    /** Work which must release the organization lock before accessing storage. */
    interface Deferred extends Runnable {
        Map<String,Object> finish(WorkspaceTransaction current);
    }
    default boolean deferred(Request request) { return false; }
    default Deferred prepare(WorkspaceTransaction tx, Request request) { throw new UnsupportedOperationException(); }
    default boolean personalLibrary() { return false; }
    Class<?> mapper();
    boolean handles(Request request);
    Map<String,Object> execute(WorkspaceTransaction tx, Request request);
    Map<String,String> accessStamp(WorkspaceTransaction tx);
    boolean removable(WorkspaceTransaction tx, long user);
    void resolve(WorkspaceTransaction tx, String operation, String scope, String reviewRef);
}
