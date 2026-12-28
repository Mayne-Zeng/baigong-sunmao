package cn.mayne.sunmao.identity;

import java.util.Map;
import cn.mayne.sunmao.identity.IdentityService.Request;

/** Installed by the application. All callbacks run after locking the organization checkpoint. */
public interface WorkspaceDomain {
    Class<?> mapper();
    boolean handles(Request request);
    Map<String,Object> execute(WorkspaceTransaction tx, Request request);
    Map<String,String> accessStamp(WorkspaceTransaction tx);
    boolean removable(WorkspaceTransaction tx, long user);
    void resolve(WorkspaceTransaction tx, String operation, String scope, String reviewRef);
}
