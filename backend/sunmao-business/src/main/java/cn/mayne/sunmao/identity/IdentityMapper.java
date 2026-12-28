package cn.mayne.sunmao.identity;

import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

// All keys include the trusted deployment scope. The checkpoint row is locked first.
interface IdentityMapper {
    record Checkpoint(String deployment, String generation, long version) {}
    record Account(long id, String ref, String login, String name, String owner, String kind,
                   boolean enabled, boolean change, String hash, long epoch, long seq) {}
    record Ticket(String ref, long user, String owner, long epoch, Long entry, String mode, String csrf) {}
    record Policy(boolean enabled, long epoch, long seq) {}
    record Workspace(String name, String announcement, int minutes, long seq) {}
    record Decision(long id, String ref, long actor, String target, String purpose, String scope,
                    long version, String status, long seq) {}
    record Grant(String ref, String role, String scope) {}
    record Receipt(String fingerprint, String body, String trace) {}
    record Event(String key, String actor, String op, String target, String result, String time,
                 String trace, String change, String authority) {}

    @Select("""
        SELECT deployment_key::text,generation_key::text,lock_version FROM iam_checkpoint
        WHERE org_id=#{org} FOR UPDATE
        """)
    Checkpoint lock(long org);

    @Insert("""
        INSERT INTO iam_checkpoint(org_id,deployment_key,generation_key,created_by,updated_by)
        VALUES(#{org},#{deployment}::uuid,#{generation}::uuid,#{actor},#{actor})
        """)
    void start(long org, String deployment, String generation, long actor);

    @Update("""
        UPDATE iam_checkpoint SET generation_key=#{generation}::uuid, updated_by=#{actor},
          updated_at=clock_timestamp(),lock_version=lock_version+1
        WHERE org_id=#{org} AND lock_version=#{version}
        """)
    int advance(long org, String generation, long actor, long version);

    @Select("SELECT preset_enabled,entry_epoch,lock_version FROM iam_login_policy WHERE org_id=#{org}")
    Policy policy(long org);

    @Insert("""
        INSERT INTO iam_login_policy(org_id,bootstrap_ref,decision_ref,created_by,updated_by)
        VALUES(#{org},#{operator},#{ref}::uuid,#{actor},#{actor})
        """)
    void seal(long org, String operator, String ref, long actor);

    @Update("""
        UPDATE iam_login_policy SET preset_enabled=#{enabled},entry_epoch=entry_epoch+1,
          decision_ref=#{ref}::uuid,lock_version=lock_version+1,updated_by=#{actor},updated_at=clock_timestamp()
        WHERE org_id=#{org} AND lock_version=#{seq}
        """)
    int policyChange(long org, String ref, boolean enabled, long actor, long seq);

    @Insert("""
        INSERT INTO iam_workspace(org_id,workspace_name,announcement,session_minutes,created_by,updated_by)
        VALUES(#{org},'百工·榫卯','',60,#{actor},#{actor})
        """)
    void initWorkspace(long org, long actor);

    @Select("SELECT workspace_name,announcement,session_minutes,lock_version FROM iam_workspace WHERE org_id=#{org}")
    Workspace workspace(long org);

    @Update("""
        UPDATE iam_workspace SET workspace_name=#{w.name},announcement=#{w.announcement},
          session_minutes=#{w.minutes},updated_by=#{actor},updated_at=clock_timestamp(),lock_version=lock_version+1
        WHERE org_id=#{org} AND lock_version=#{w.seq}
        """)
    int configure(long org, Workspace w, long actor);

    String ACCOUNT = """
        SELECT id,public_id::text,login_name,display_name,owner_ref,account_kind,enabled,
          must_change,password_hash,credential_epoch,lock_version FROM iam_account
        WHERE org_id=#{org} AND deleted_at IS NULL
        """;

    @Select(ACCOUNT + " AND login_name=#{login}")
    Account login(long org, String login);

    @Select(ACCOUNT + " AND public_id=#{ref}::uuid")
    Account account(long org, String ref);

    @Select(ACCOUNT + " AND id=#{id}")
    Account user(long org, long id);

    @Select(ACCOUNT + " ORDER BY id")
    List<Account> accounts(long org);

    @Select(value = """
        WITH allocated AS (SELECT nextval(pg_get_serial_sequence('iam_account','id')) AS n)
        INSERT INTO iam_account(id,org_id,public_id,login_name,display_name,account_kind,
          owner_ref,password_hash,created_by,updated_by) OVERRIDING SYSTEM VALUE
        SELECT n,#{org},#{ref}::uuid,#{login},#{name},#{kind},#{owner},#{hash},
          coalesce(#{actor},n),coalesce(#{actor},n) FROM allocated
        ON CONFLICT (org_id,login_name) DO NOTHING RETURNING id
        """, affectData = true)
    Long create(long org, String ref, String login, String name, String kind, String owner, String hash, Long actor);

    @Update("""
        UPDATE iam_account SET password_hash=#{hash},must_change=#{reset},credential_epoch=credential_epoch+1,
          lock_version=lock_version+1,updated_by=#{actor},updated_at=clock_timestamp()
        WHERE org_id=#{org} AND id=#{a.id} AND lock_version=#{a.seq} AND deleted_at IS NULL
          AND owner_ref=#{a.owner} AND credential_epoch=#{a.epoch} AND (enabled OR #{reset})
        """)
    int password(long org, Account a, long actor, String hash, boolean reset);

    @Update("""
        UPDATE iam_account SET enabled=#{enabled},credential_epoch=credential_epoch+1,
          deleted_at=CASE WHEN #{remove} THEN clock_timestamp() END,
          deleted_by=CASE WHEN #{remove} THEN #{actor} END,
          lock_version=lock_version+1,updated_by=#{actor},updated_at=clock_timestamp()
        WHERE org_id=#{org} AND id=#{a.id} AND lock_version=#{a.seq} AND deleted_at IS NULL
        """)
    int status(long org, Account a, long actor, boolean enabled, boolean remove);

    @Update("""
        UPDATE iam_account SET display_name=#{name},lock_version=lock_version+1,
          updated_by=#{actor},updated_at=clock_timestamp()
        WHERE org_id=#{org} AND id=#{a.id} AND lock_version=#{a.seq} AND deleted_at IS NULL
        """)
    int touch(long org, Account a, long actor, String name);

    @Insert("""
        INSERT INTO iam_session(org_id,session_ref,csrf_ref,user_id,owner_ref,credential_epoch,
          entry_epoch,mode,expires_at,created_by,updated_by)
        VALUES(#{org},#{t.ref},#{t.csrf},#{t.user},#{t.owner},#{t.epoch},#{t.entry},#{t.mode},
          clock_timestamp()+#{minutes}*interval '1 minute',#{t.user},#{t.user})
        """)
    void issue(long org, Ticket t, int minutes);

    @Select("""
        SELECT session_ref,user_id,owner_ref,credential_epoch,entry_epoch,mode,csrf_ref FROM iam_session
        WHERE org_id=#{org} AND session_ref=#{ref} AND ended_at IS NULL AND expires_at>clock_timestamp()
        """)
    Ticket session(long org, String ref);

    @Update("""
        UPDATE iam_session SET ended_at=clock_timestamp(),updated_at=clock_timestamp(),
          updated_by=#{actor},lock_version=lock_version+1
        WHERE org_id=#{org} AND user_id=#{user} AND ended_at IS NULL AND (#{all} OR session_ref=#{ref})
        """)
    int end(long org, long user, long actor, String ref, boolean all);

    @Insert("""
        INSERT INTO iam_access_basis(org_id,public_id,actor_id,target_user_id,purpose,scope_ref,
          expected_version,reason,status,created_by,updated_by)
        VALUES(#{org},#{ref}::uuid,#{actor},
          (SELECT id FROM iam_account WHERE org_id=#{org} AND public_id=NULLIF(#{target},'policy')::uuid),#{purpose},#{scope},#{seq},#{reason},'pending',#{actor},#{actor})
        """)
    void decide(long org, String ref, long actor, String target, String purpose, String scope, long seq, String reason);

    @Select("""
        SELECT b.id,b.public_id::text,b.actor_id,coalesce(a.public_id::text,'policy'),b.purpose,
          b.scope_ref,b.expected_version,b.status,b.lock_version
        FROM iam_access_basis b LEFT JOIN iam_account a ON (a.org_id,a.id)=(b.org_id,b.target_user_id)
        WHERE b.org_id=#{org} AND b.public_id=#{ref}::uuid
        """)
    Decision decision(long org, String ref);

    @Update("""
        UPDATE iam_access_basis SET status=#{status},auth_epoch=auth_epoch+1,lock_version=lock_version+1,
          updated_by=#{actor},updated_at=clock_timestamp()
        WHERE org_id=#{org} AND id=#{d.id} AND lock_version=#{d.seq} AND status=#{d.status}
        """)
    int transition(long org, Decision d, String status, long actor);

    @Insert("""
        INSERT INTO iam_role_grant(org_id,basis_id,user_id,role_key,scope_ref,created_by)
        VALUES(#{org},#{d.id},#{user},#{d.purpose},#{d.scope},#{actor})
        """)
    void grant(long org, Decision d, long user, long actor);

    @Select("""
        SELECT b.public_id::text,g.role_key,g.scope_ref FROM iam_role_grant g
        JOIN iam_access_basis b ON (b.org_id,b.id)=(g.org_id,g.basis_id)
        WHERE g.org_id=#{org} AND g.user_id=#{user} AND b.status='active'
        ORDER BY b.id
        """)
    List<Grant> grants(long org, long user);

    @Insert("""
        INSERT INTO audit_success(org_id,public_id,actor_id,action,resource_key,trace_key,auth_ref,result_ref,change_ref)
        VALUES(#{org},#{id}::uuid,#{actor},#{op},#{scope},#{trace}::uuid,#{auth},#{result},#{change})
        """)
    void success(long org, String id, long actor, String op, String scope, String trace, String auth,
                 String result, String change);

    @Insert("""
        INSERT INTO audit_failure(org_id,public_id,actor_id,action,resource_key,trace_key,reason_code)
        VALUES(#{org},#{id}::uuid,#{actor},#{op},#{scope},#{trace}::uuid,#{code})
        """)
    void failure(long org, String id, Long actor, String op, String scope, String trace, String code);

    @Insert("""
        INSERT INTO audit_hold(org_id,public_id,actor_id,action,resource_key,trace_key,reason_code)
        VALUES(#{org},#{id}::uuid,#{actor},#{op},#{scope},#{trace}::uuid,'HOLD_REQUIRED')
        """)
    void hold(long org, String id, long actor, String op, String scope, String trace);

    record Hold(String ref, String action, String scope) {}
    String OPEN_HOLD = """
        FROM audit_hold h LEFT JOIN audit_resolution r ON (r.org_id,r.hold_ref)=(h.org_id,h.public_id)
        WHERE h.org_id=#{org} AND r.hold_ref IS NULL
        """;

    @Select("SELECT h.public_id::text,h.action,h.resource_key " + OPEN_HOLD + " AND h.public_id=#{ref}::uuid")
    Hold openHold(long org, String ref);

    @Insert("""
        INSERT INTO audit_resolution(org_id,hold_ref,success_ref,review_ref)
        VALUES(#{org},#{hold}::uuid,#{success}::uuid,#{review})
        """)
    void resolve(long org, String hold, String success, String review);

    @Select("SELECT EXISTS(SELECT 1 " + OPEN_HOLD + " AND h.resource_key=#{scope})")
    boolean held(long org, String scope);

    // A V1 linked withdrawal can leave an unresolved hold on an already withdrawn grant.
    @Select("SELECT EXISTS(SELECT 1 " + OPEN_HOLD + """
        AND h.action IN ('grantRole','restrict') AND EXISTS (
          SELECT 1 FROM iam_access_basis b
          JOIN iam_role_grant g ON (g.org_id,g.basis_id)=(b.org_id,b.id)
          WHERE b.org_id=h.org_id AND g.user_id=#{user} AND b.public_id::text=h.resource_key))
        """)
    boolean roleHeld(long org, long user);

    @Select("""
        SELECT c.fingerprint,c.response_body::text,s.trace_key::text FROM audit_command c
        JOIN audit_success s ON (s.org_id,s.public_id)=(c.org_id,c.success_ref)
        WHERE c.org_id=#{org} AND c.actor_id=#{actor} AND c.action=#{op}
          AND c.resource_key=#{scope} AND c.request_key=#{key}
        """)
    Receipt original(long org, long actor, String op, String scope, String key);

    @Insert("""
        INSERT INTO audit_command(org_id,actor_id,action,resource_key,request_key,fingerprint,response_body,success_ref)
        VALUES(#{org},#{actor},#{op},#{scope},#{key},#{fingerprint},#{body}::jsonb,#{success}::uuid)
        """)
    void receipt(long org, long actor, String op, String scope, String key, String fingerprint,
                 String body, String success);

    @Select("""
        SELECT e.event_key,a.public_id::text,e.action,e.resource_key,e.outcome,e.recorded_at::text,
          e.trace_key::text,e.change_ref,e.auth_ref FROM (
          SELECT 's-'||public_id event_key,org_id,actor_id,action,resource_key,'成功' outcome,
            recorded_at,trace_key,change_ref,auth_ref FROM audit_success
          WHERE org_id=#{org} AND (#{admin} OR actor_id=#{actor}) AND (#{list} OR public_id=#{ref}::uuid AND #{success})
          UNION ALL
          SELECT 'f-'||public_id,org_id,actor_id,action,resource_key,reason_code,
            recorded_at,trace_key,'','' FROM audit_failure
          WHERE org_id=#{org} AND (#{admin} OR actor_id=#{actor}) AND (#{list} OR public_id=#{ref}::uuid AND NOT #{success})
        ) e LEFT JOIN iam_account a ON (a.org_id,a.id)=(e.org_id,e.actor_id)
        ORDER BY e.recorded_at DESC,e.event_key LIMIT 200
        """)
    List<Event> events(long org, long actor, boolean admin, boolean list, String ref, boolean success);
}
