"""Exercise the packaged service on two loopback nodes and a disposable PostgreSQL 17."""
import concurrent.futures
import contextlib
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
IMAGE = "postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325"
JAR = next((ROOT / "backend/sunmao-app/target").glob("sunmao-app-*.jar"))
JAVA = ["java", "-jar", str(JAR)]


def check(ok, label):
    if not ok:
        raise AssertionError(label)


def run(*args, **kwargs):
    return subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def output(*args, **kwargs):
    return run(*args, stdout=subprocess.PIPE, text=True, **kwargs).stdout.strip()


def random_key():
    return str(uuid.uuid4())


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return str(sock.getsockname()[1])


def wait_for(test):
    for _ in range(150):
        try:
            if test():
                return
        except OSError:
            pass
        time.sleep(.1)
    raise TimeoutError("service did not become ready")


@contextlib.contextmanager
def database():
    endpoint = os.environ.get("DOCKER_HOST") or output(
        "docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
    check(endpoint.startswith("unix://"), "local Docker socket required")
    owner = secrets.token_hex(24)
    runtime = secrets.token_hex(24)
    container = output("docker", "run", "-d", "--rm", "-e", "POSTGRES_PASSWORD", "-p",
                       "127.0.0.1::5432", IMAGE, env={**os.environ, "POSTGRES_PASSWORD": owner})
    try:
        base = ["docker", "exec", "-i", container]
        wait_for(lambda: subprocess.run([*base, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
                                        stdout=subprocess.DEVNULL).returncode == 0)

        def sql(query, db="postgres", user="postgres", fail=False):
            result = subprocess.run([*base, "psql", "-XqAt", "-U", user, "-d", db, "-v", "ON_ERROR_STOP=1"],
                                    input=query, text=True, capture_output=True)
            if fail:
                check(result.returncode != 0 and fail in result.stderr, "wrong SQL rejection")
            elif result.returncode:
                raise RuntimeError("isolated SQL failed: " + result.stderr.splitlines()[0][:100])
            return result.stdout.strip()

        sql(f"CREATE ROLE sunmao_identity LOGIN PASSWORD '{runtime}';")
        mapped = output("docker", "port", container, "5432/tcp").split(":")[-1]
        yield sql, mapped, owner, runtime
    finally:
        run("docker", "stop", container, stdout=subprocess.DEVNULL)


@contextlib.contextmanager
def server(args, env, log, url):
    with open(log, "ab") as file:
        proc = subprocess.Popen(args, env=env, cwd=ROOT, stdout=file, stderr=subprocess.STDOUT)
        try:
            def ready():
                check(proc.poll() is None, "local service exited: " + log.name)
                with urllib.request.urlopen(url, timeout=1) as response:
                    return response.status == 200
            wait_for(ready)
            yield
        finally:
            proc.terminate()
            proc.wait(timeout=15)


class Client:
    def __init__(self, base):
        self.base = base
        self.jar = http.cookiejar.CookieJar()
        self.http = urllib.request.build_opener(urllib.request.ProxyHandler({}),
                                                urllib.request.HTTPCookieProcessor(self.jar))
        self.token = self.call("session")["csrfToken"]

    def call(self, path, body=None, *, key=None, seq=None, error=None, node=None, csrf=True):
        headers = {"Content-Type": "application/json"}
        if isinstance(body, bytes):
            headers["Content-Type"] = "application/octet-stream"
        if body is not None and csrf:
            headers["X-CSRF-TOKEN"] = self.token
        if key:
            headers["Idempotency-Key"] = key
        if seq is not None:
            headers["If-Match"] = f'"{seq}"'
        req = urllib.request.Request((node or self.base) + "/api/v1/" + path,
                                     body if body is None or isinstance(body, bytes) else json.dumps(body).encode(), headers)
        try:
            response = self.http.open(req, timeout=15)
        except urllib.error.HTTPError as e:
            response = e
        with response:
            data = json.load(response)
            if error:
                check((response.status, data.get("code")) == error, (path, response.status, data.get("code")))
                check(set(data) == {"code", "traceId", "message", "action"}, "unexpected error fields")
            else:
                check(response.status == 200, (path, response.status, data.get("code")))
                if "seq" in data:
                    check(response.headers["ETag"] == '"%s"' % data["seq"], "strong ETag missing")
                if "csrfToken" in data:
                    if body is not None:
                        check(self.token != data["csrfToken"], "token not rotated")
                    self.token = data["csrfToken"]
            return data

    def login(self, name, password, method="personal", **kwargs):
        return self.call("session/login", dict(loginName=name, password=password, method=method), **kwargs)

    def decide(self, target, purpose, seq):
        return self.call("identity/decisions", dict(target=target, purpose=purpose, seq=seq,
                                                   scope="workspace", reason="isolated verification"))["ref"]


def exercise(a, b, sql, password):
    lead = Client(a)
    marker = "private-verification-marker"
    csrf_error = lead.call("session/login", {"password":marker}, csrf=False, error=(403, "CSRF_INVALID"))
    check(marker not in str(csrf_error), "csrf error sanitized")
    malformed = urllib.request.Request(a + "/api/v1/session/login", ('{"password":"' + marker).encode(),
                                       headers={"Content-Type":"application/json", "X-CSRF-TOKEN":lead.token})
    try:
        lead.http.open(malformed, timeout=15)
        raise AssertionError("invalid JSON must be rejected")
    except urllib.error.HTTPError as failure:
        problem = json.load(failure)
        check(failure.code == 400 and problem["code"] == "INVALID_INPUT" and marker not in str(problem),
              "malformed request sanitized")
    check(sql("SELECT count(*) FROM audit_failure e WHERE row_to_json(e)::text LIKE '%private-verification-marker%'") == "0",
          "sensitive input must not enter rejection audit")
    check(lead.login("lead", password)["state"] == "change_only", "first login")
    lead.call("identity/work", error=(403, "ACCESS_DENIED"))
    reused = lead.call("session/password", dict(newPassword=password), error=(422, "PASSWORD_REUSED"))
    check(reused["action"] == "edit" and "当前密码" in reused["message"] and password not in str(reused),
          "actionable rejection, no secret")
    trace = str(uuid.UUID(reused["traceId"]))
    check(sql("SELECT reason_code FROM audit_failure WHERE org_id=17 AND trace_key='" + trace +
              "' AND action='changePassword'") == "PASSWORD_REUSED", "same audited rejection")
    check(lead.call("session")["state"] == "change_only", "rejected change did not issue a session")
    lead.call("session/password", {}, error=(400, "INVALID_INPUT"))
    lead.call("session/password", dict(newPassword="x"), error=(422, "PASSWORD_INVALID"))
    updated = random_key()
    person = lead.call("session/password", dict(newPassword=updated))["personId"]
    lead.call("session/password", dict(newPassword=updated), error=(422, "PASSWORD_REUSED"))
    check(all(c.has_nonstandard_attr("HttpOnly") for c in lead.jar), "cookie protection")
    check(lead.call("session", node=b)["personId"] == person, "same user on node B")
    Client(b).login("lead", password, error=(403, "ACCESS_DENIED"))
    peer = Client(b)
    peer.login("lead", updated)
    workspace = peer.call("identity/work")
    settings = dict(name="Test", announcement="", sessionMinutes=60)
    for key, value, code in [
            ("name", "w"*25, "WORKSPACE_NAME_INVALID"),
            ("announcement", "w"*121, "ANNOUNCEMENT_TOO_LONG"),
            ("sessionMinutes", 61, "SESSION_DURATION_INVALID")]:
        peer.call("identity/workspace", {**settings, key:value}, seq=workspace["seq"], error=(422,code))
    check(peer.call("identity/work")["seq"] == workspace["seq"], "invalid settings changed version")
    initial = random_key()
    create = dict(loginName="preset1", initialPassword=initial, displayName="Preset", kind="preset", ownerRef="new")
    target = lead.call("people", create)["id"]
    peer.call("people", create, error=(409, "DUPLICATE"))
    Client(a).login("preset1", initial, "preset", error=(403, "ENTRY_CLOSED"))
    Client(a).login("preset1", initial, error=(403, "ACCESS_DENIED"))
    lead.call("people", {**create, "displayName":"x"*49}, error=(422, "DISPLAY_NAME_INVALID"))
    lead.call("people", {**create, "loginName":"ldap-sample"}, error=(422, "LOGIN_NAME_INVALID"))
    lead.call("login-policy", dict(presetEnabled=False, decisionRef=random_key()),
              seq=1, key=random_key(), error=(409, "POLICY_UNCHANGED"))
    lead.call("identity/decisions", dict(target="policy", purpose="open", scope="workspace",
              seq=2, reason="isolated verification"), error=(412, "VERSION_CHANGED"))
    lead.call("restrictions", dict(basisId=random_key(), reasonRef=random_key(), confirmed=False),
              key=random_key(), error=(422, "ROLE_CONFIRMATION_REQUIRED"))
    ref = lead.decide("policy", "open", 1)
    policy = dict(presetEnabled=True, decisionRef=ref)
    key = random_key()
    lookup = dict(operationId="setPolicy", scope="collection.setPolicy", key=key)
    check(peer.call("commands/lookup", lookup)["state"] == "unknown", "before submission")
    lead.call("login-policy", policy, key=key, error=(428, "IF_MATCH_REQUIRED"))
    def compete(first, second, path, body, key, seq, rollback):
        # The sequence is deliberately outside transaction rollback. The first writer pauses
        # after modifying business state, just before its success audit becomes visible.
        sql("""
            CREATE SEQUENCE first_writer;
            GRANT USAGE ON first_writer TO sunmao_identity;
            CREATE FUNCTION pause_write() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
              IF nextval('first_writer') = 1 THEN
                PERFORM pg_sleep(1.5);
                IF TG_ARGV[0]='rollback' THEN RAISE EXCEPTION 'test rollback'; END IF;
              END IF;
              RETURN NEW;
            END $$;
            CREATE TRIGGER pause_first BEFORE INSERT ON audit_success FOR EACH ROW
            EXECUTE FUNCTION pause_write('""" + ("rollback" if rollback else "commit") + """');""")
        try:
            with concurrent.futures.ThreadPoolExecutor(2) as pool:
                writer = pool.submit(first.call, path, body, key=key, seq=seq,
                                     error=(503, "AUDIT_UNAVAILABLE") if rollback else None)
                wait_for(lambda: sql("SELECT count(*) FROM pg_stat_activity WHERE wait_event='PgSleep'") == "1")
                waiter = pool.submit(second.call, path, body, key=key, seq=seq)
                wait_for(lambda: sql("""SELECT count(*) FROM pg_stat_activity a JOIN pg_stat_activity b
                    ON b.pid=ANY(pg_blocking_pids(a.pid)) WHERE b.wait_event='PgSleep'
                    AND a.wait_event_type='Lock'""") == "1")
                before, after = writer.result(), waiter.result()
                check(rollback or before == after, "original response not retained")
                check(after["seq"] == seq+1, "wrong committed version")
            check(sql("""SELECT count(*) FROM audit_command c JOIN audit_success a
                     ON (c.org_id,c.success_ref)=(a.org_id,a.public_id)
                     WHERE c.org_id=17 AND c.request_key='""" + key + "'") == "1", "one committed result")
        finally:
            sql("DROP TRIGGER pause_first ON audit_success; DROP FUNCTION pause_write(); DROP SEQUENCE first_writer;")

    compete(lead, peer, "login-policy", policy, key, 1, False)
    check(peer.call("commands/lookup", lookup)["result"] == dict(presetEnabled=True, seq=2), "lost response")
    peer.call("login-policy", {**policy, "presetEnabled": False}, key=key, seq=1, error=(409, "KEY_CONFLICT"))
    peer.call("login-policy", policy, key=random_key(), seq=1, error=(412, "VERSION_CHANGED"))
    first, second = Client(a), Client(b)
    for c in [first, second]:
        check(c.login("preset1", initial, "preset")["state"] == "change_only", "preset change")
    new = random_key()

    def race(c):
        try:
            return c.call("session/password", dict(newPassword=new))["state"]
        except AssertionError as failure:
            if failure.args[0] == ("session/password", 401, "SESSION_REQUIRED"):
                return "expired"
            raise

    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        check(sorted(pool.map(race, [first, second])) == ["authenticated", "expired"], "two first logins")
    user = Client(b)
    user.login("preset1", new, "preset")
    user.call("commands/lookup", lookup, error=(403, "ACCESS_DENIED"))
    user.call("people/" + person, error=(404, "NOT_FOUND"))
    audit = lead.call("identity/work")["log"]
    event = next(e["key"] for e in audit if e["op"] == "setPolicy" and e["result"] == "成功")
    user.call("audit/" + event, error=(404, "NOT_FOUND"))
    check(lead.call("audit/" + event)["id"] == event, "authorized audit")
    grant = dict(roleKey="product", scopeRef="workspace", basisId=peer.decide(target, "product", 2))
    grant_key = random_key()
    path = "people/" + target
    # An unavailable success audit rolls back both the role and receipt. Reverse the winner.
    sql("REVOKE INSERT ON audit_success FROM sunmao_identity")
    try:
        peer.call(path + "/roles", grant, key=grant_key, seq=2, error=(503, "AUDIT_UNAVAILABLE"))
    finally:
        sql("GRANT INSERT ON audit_success TO sunmao_identity")
    check(lead.call(path)["seq"] == 2 and sql("SELECT count(*) FROM audit_command WHERE action='grantRole' AND org_id=17") == "0", "rollback")
    compete(peer, lead, path + "/roles", grant, grant_key, 2, True)
    check(lead.call(path)["seq"] == 3, "reverse writer committed once")
    check(peer.call(path + "/roles", grant, key=grant_key, seq=2)["state"] == "active", "replay before version")
    peer.call(path + "/actions", dict(action="enable", approvalRef=random_key()),
              seq=3, error=(409, "ACCOUNT_STATE_UNCHANGED"))
    peer.call(path + "/remove", dict(confirmed=True, approvalRef=random_key()),
              seq=3, error=(409, "ACCOUNT_REMOVAL_BLOCKED"))
    reset = dict(action="reset", approvalRef=peer.decide(target, "reset", 3),
                 ownerRef=target, initialPassword=random_key())
    peer.call(path + "/actions", {**reset, "ownerRef": person}, seq=3, error=(409, "BASIS_CHANGED"))
    peer.call(path + "/actions", reset, seq=3)
    check(user.call("session")["state"] == "anonymous", "reset invalidation")
    user.login("preset1", reset["initialPassword"], "preset")
    user.call("session/password", dict(newPassword=reset["initialPassword"]), error=(422, "PASSWORD_REUSED"))
    close = dict(presetEnabled=False, decisionRef=peer.decide("policy", "close", 2))
    peer.call("login-policy", close, key=random_key(), seq=2)
    peer.call("login-policy", dict(presetEnabled=True, decisionRef=peer.decide("policy", "open", 3)),
              key=random_key(), seq=3)
    user.call("session/password", dict(newPassword=random_key()), error=(401, "SESSION_REQUIRED"))
    check(lead.call("session")["state"] == "authenticated", "independent session")
    check(peer.call("commands/lookup", lookup)["result"]["seq"] == 2, "frozen original")
    user.login("preset1", reset["initialPassword"], "preset")
    user.call("session/password", dict(newPassword=random_key()))
    disable = dict(action="disable", approvalRef=lead.decide(target, "disable", 5))
    sql("REVOKE INSERT ON audit_success FROM sunmao_identity")
    try:
        lead.call(path + "/actions", disable, seq=5, error=(503, "HOLD_REQUIRED"))
    finally:
        sql("GRANT INSERT ON audit_success TO sunmao_identity")
    check(peer.call(path)["enabled"] and user.call("session")["state"] == "anonymous", "hold on second node")
    check(sql("SELECT count(*) FROM audit_hold WHERE org_id=17") == "1", "hold evidence")
    peer.call("session/logout", {})
    check(lead.call("session")["personId"] == person, "independent logout")
    check(sql("SELECT count(*) FROM audit_command WHERE org_id=17 AND action='setPolicy'") == "3", "exact receipts")
    check(sql("SELECT count(*) FROM audit_failure WHERE actor_id IS NULL AND action='login'") != "0", "anonymous failure")
    sql("UPDATE audit_success SET result_ref='other'", user="sunmao_identity", fail="permission denied")
    sql("DELETE FROM audit_command", user="sunmao_identity", fail="permission denied")
    sql("INSERT INTO iam_role_grant SELECT 17,basis_id,user_id,role_key,scope_ref,created_at,created_by FROM iam_role_grant WHERE org_id=92 LIMIT 1",
        fail="foreign key")
    sql("UPDATE iam_role_grant SET user_id=(SELECT id FROM iam_account WHERE org_id=17 AND login_name='lead') WHERE org_id=17 AND role_key='product'", fail="foreign key")
    sql("UPDATE iam_role_grant SET scope_ref='other' WHERE org_id=17 AND role_key='product'", fail="foreign key")
    sql("UPDATE iam_role_grant SET role_key='admin' WHERE org_id=17 AND role_key='product'", fail="foreign key")
    sql("UPDATE iam_login_policy SET decision_ref=gen_random_uuid() WHERE org_id=17", fail="foreign key")
    # Losing administration removes visibility of even the original writer's receipts.
    secret = random_key()
    deputy = lead.call("people", dict(loginName="deputy", displayName="Deputy", kind="personal",
                                       initialPassword=secret, ownerRef="new"))["id"]
    roles = "people/" + deputy + "/roles"
    grant_admin = dict(roleKey="admin", scopeRef="workspace", basisId=lead.decide(deputy, "admin", 1))
    lead.call(roles, grant_admin, key=random_key(), seq=1)
    delegate = Client(b)
    delegate.login("deputy", secret)
    delegate.call("session/password", dict(newPassword=random_key()))
    check(delegate.call("commands/lookup", lookup)["state"] == "unknown", "other administrator isolation")
    composite = dict(systemRole="admin", businessRoles=["product","project"],reason="both", confirmed=False)
    lead.call(roles, composite, key=random_key(), seq=3)
    combined = delegate.call("identity/context")["actor"]
    check(combined["admin"] and combined["businessRoles"]==["product","project"], "administrator plus both")
    lead.call(roles, {**composite,"systemRole":"member","confirmed":True}, key=random_key(), seq=4)
    demoted = delegate.call("identity/context")["actor"]
    check(not demoted["admin"] and demoted["businessRoles"]==["product","project"], "demote without business loss")
    lead.call(roles, {**composite,"businessRoles":[],"confirmed":True}, key=random_key(),seq=5)
    saved = dict(operationId="setPolicy", key=random_key(), scope="collection.setPolicy")
    close = dict(presetEnabled=False, decisionRef=delegate.decide("policy", "close", 4))
    delegate.call("login-policy", close, key=saved["key"], seq=4)
    check(delegate.call("commands/lookup", saved)["state"] == "committed", "receipt owner")
    lead.call(roles, dict(roleKey="member", scopeRef="workspace", basisId=lead.decide(deputy, "member", 6)),
              key=random_key(), seq=6)
    delegate.call("commands/lookup", saved, error=(403, "ACCESS_DENIED"))
    delegate.call("login-policy", close, key=saved["key"], seq=4, error=(403, "ACCESS_DENIED"))
    lead.call("login-policy", dict(presetEnabled=True, decisionRef=lead.decide("policy", "open", 5)),
              key=random_key(), seq=5)
    roles_and_people(lead, delegate, sql, person, deputy, target, create)
    sql("UPDATE iam_session SET expires_at=clock_timestamp() WHERE org_id=17 AND ended_at IS NULL")
    check(lead.call("session", node=b)["state"] == "anonymous", "expiry across nodes")
    print("B02/B01/B03 two nodes, transaction contention, recovery, roles and audit passed", flush=True)
    return updated


def roles_and_people(lead, delegate, sql, person, deputy, held_person, create):
    def roles(system, *business):
        return dict(systemRole=system, businessRoles=list(business), reason="role test", confirmed=True)

    lead.call("people", {**create, "loginName":"invalid", "ownerRef":"arbitrary"}, error=(404, "NOT_FOUND"))
    lead.call("people", {**create, "loginName":"invalid", "ownerRef":held_person}, error=(409, "BASIS_CHANGED"))
    alias = lead.call("people", {**create, "loginName":"sameperson", "ownerRef":person})["id"]
    lead.call("people/"+alias+"/roles", roles("member", "project"), key=random_key(), seq=1,
              error=(403, "ACCESS_DENIED"))
    check(sql("""SELECT count(DISTINCT owner_ref) FROM iam_account WHERE org_id=17
                AND login_name IN ('sameperson','lead')""") == "1", "shared person")
    check(sql("""SELECT count(DISTINCT owner_ref) FROM iam_account WHERE org_id=17
                AND login_name IN ('deputy','lead','preset1')""") == "3", "independent new persons")
    path = "people/" + deputy + "/roles"
    for role in ("writer", "reviewer"):
        lead.call("identity/decisions", dict(target=deputy, seq=7, purpose=role, scope="workspace", reason="test"),
                  error=(400, "INVALID_INPUT"))
        lead.call(path, roles("member", role), key=random_key(), seq=7, error=(400, "INVALID_INPUT"))
    both = {**roles("member","product","project"), "confirmed":False}
    key = random_key()
    lead.call(path, both, key=key, seq=7)
    lead.call(path, both, key=key, seq=7)
    check(delegate.call("identity/context")["actor"]["businessRoles"] == ["product","project"], "two roles")
    lead.call(path, roles("admin"), key=key, seq=7, error=(409, "KEY_CONFLICT"))
    lead.call(path, roles("admin"), key=random_key(), seq=7, error=(412, "VERSION_CHANGED"))
    lead.call(path, roles("member","project","product"), key=random_key(), seq=8, error=(422,"ROLE_UNCHANGED"))
    lead.call(path, {**roles("admin"), "confirmed":False}, key=random_key(), seq=8, error=(422,"ROLE_CONFIRMATION_REQUIRED"))
    missing = roles("admin")
    del missing["confirmed"]
    lead.call(path, missing, key=random_key(), seq=8, error=(400,"INVALID_INPUT"))
    check(lead.call("people/"+deputy)["seq"] == 8, "role errors do not advance version")
    # More than a page of other actors must not displace the administrator's personal history.
    sql("""INSERT INTO audit_success(org_id,public_id,actor_id,action,resource_key,trace_key,auth_ref,result_ref,change_ref)
           SELECT 17,gen_random_uuid(),a.id,'login',a.public_id::text,gen_random_uuid(),'personal','login','test'
           FROM iam_account a,generate_series(1,205) t WHERE a.org_id=17 AND a.login_name='deputy'""")
    work = lead.call("identity/work")
    check(len(work["log"]) == 200 and all(r["actor"] == deputy for r in work["log"]), "recent global audit")
    check(work["personalLog"] and all(r["actor"] == person for r in work["personalLog"]), "personal audit")
    other = delegate.call("identity/work")
    check(not other["personalLog"] and all(r["actor"] == deputy for r in other["log"]), "own records only")
    blocked = random_key()
    sql("REVOKE INSERT ON audit_success FROM sunmao_identity")
    try:
        lead.call(path, roles("admin"), key=blocked, seq=8, error=(503, "HOLD_REQUIRED"))
    finally:
        sql("GRANT INSERT ON audit_success TO sunmao_identity")
    for node in [lead.base, delegate.base]:
        actor = delegate.call("identity/context", node=node)["actor"]
        check(actor["roleHeld"] and not actor["admin"] and not actor["businessRoles"], "both removals held")
        lead.call(path, roles("admin"), node=node, key=blocked, seq=8, error=(503,"HOLD_REQUIRED"))
        check(lead.call("identity/context", node=node)["actor"]["admin"], "unrelated authority")
    check(lead.call("commands/lookup", dict(operationId="grantRole",scope=deputy,key=blocked))["state"] == "unknown",
          "no false receipt")
    check(sql("SELECT count(*) FROM audit_hold WHERE org_id=17 AND action='grantRole'") == "2", "two holds")

    # A V1 fixture with a historical global decision and an obsolete object grant.
    legacy = lead.call("people", {**create,"loginName":"legacy","displayName":"Legacy"})["id"]
    sql("""WITH old AS (
           INSERT INTO iam_access_basis(org_id,public_id,actor_id,target_user_id,purpose,scope_ref,
              expected_version,reason,status,created_by,updated_by)
           SELECT 17,gen_random_uuid(),a.id,b.id,r.role,r.area,1,'legacy',r.state,a.id,a.id
           FROM iam_account a,iam_account b,(VALUES ('writer','workspace','active'),('reviewer','workspace','active'),
              ('writer','project-a','active'),('writer','workspace','pending')) r(role,area,state)
           WHERE a.org_id=17 AND b.org_id=17 AND a.login_name='lead' AND b.login_name='legacy'
           RETURNING *)
           INSERT INTO iam_role_grant(org_id,basis_id,user_id,role_key,scope_ref,created_by)
           SELECT org_id,id,target_user_id,purpose,scope_ref,actor_id FROM old WHERE status='active'""")
    member = next(p for p in lead.call("identity/work")["people"] if p["id"] == legacy)
    check(member["role"] == "member" and not member["businessRoles"] and not member["writer"], "no inherited access")
    sql("""WITH history AS (
            INSERT INTO audit_success(org_id,public_id,actor_id,action,resource_key,trace_key,auth_ref,result_ref,change_ref)
            SELECT 17,gen_random_uuid(),a.id,'grantRole',b.public_id::text,gen_random_uuid(),'legacy','old-grant','1/2'
            FROM iam_account a,iam_account b WHERE a.org_id=17 AND b.org_id=17
              AND a.login_name='lead' AND b.login_name='legacy' RETURNING *)
           INSERT INTO audit_command(org_id,actor_id,action,resource_key,request_key,fingerprint,response_body,success_ref)
           SELECT org_id,actor_id,action,resource_key,'old-grant','legacy',
             jsonb_build_object('id','old-grant','state','active','seq',2,'traceId',trace_key),public_id FROM history""")
    history = lead.call("commands/lookup", dict(operationId="grantRole",scope=legacy,key="old-grant"))
    check(history["result"]["id"] == "old-grant" and history["state"] == "committed", "legacy receipt remains readable")
    old = sql("SELECT public_id FROM iam_access_basis WHERE org_id=17 AND status='pending' AND purpose='writer' LIMIT 1")
    lead.call("people/"+legacy+"/roles", dict(roleKey="writer",scopeRef="workspace",basisId=old),
              key=random_key(), seq=1, error=(400,"INVALID_INPUT"))
    lead.call("people/"+legacy+"/actions", dict(action="disable",approvalRef=lead.decide(legacy,"disable",1)),seq=1)
    lead.call("people/"+legacy+"/remove", dict(confirmed=True,approvalRef=lead.decide(legacy,"remove",2)),seq=2)
    check(sql("SELECT count(*) FROM iam_role_grant WHERE org_id=17 AND role_key IN ('writer','reviewer')") == "3",
          "legacy authorization history retained")
    print("Dual roles, retired grants, same person, scoped history and mixed restriction passed", flush=True)


def old_holds(lead, sql):
    for login in ["old-first","old-second","old-linked"]:
        lead.call("people",dict(loginName=login,displayName=login,kind="personal",
                               ownerRef="new",initialPassword=random_key()))
    sql("""
        WITH old AS (
          INSERT INTO iam_access_basis(org_id,public_id,actor_id,target_user_id,purpose,scope_ref,
            expected_version,reason,status,created_by,updated_by)
          SELECT 17,gen_random_uuid(),a.id,b.id,r.role,'workspace',1,'old',
            CASE WHEN b.login_name='old-linked' THEN 'withdrawn' ELSE 'active' END,a.id,a.id
          FROM iam_account a,iam_account b,(VALUES ('writer'),('reviewer')) r(role)
          WHERE a.org_id=17 AND b.org_id=17 AND a.login_name='lead'
            AND b.login_name IN ('old-first','old-second','old-linked') RETURNING *)
        INSERT INTO iam_role_grant(org_id,basis_id,user_id,role_key,scope_ref,created_by)
          SELECT org_id,id,target_user_id,purpose,scope_ref,actor_id FROM old;
        INSERT INTO audit_hold(org_id,public_id,actor_id,action,resource_key,trace_key,reason_code)
          SELECT 17,gen_random_uuid(),b.actor_id,'restrict',b.public_id::text,gen_random_uuid(),'HOLD_REQUIRED'
          FROM iam_access_basis b JOIN iam_account a ON a.org_id=b.org_id AND a.id=b.target_user_id
          WHERE a.org_id=17 AND (a.login_name IN ('old-first','old-second')
            OR (a.login_name='old-linked' AND b.purpose='reviewer'));
    """)
    old = [p for p in lead.call("identity/work")["people"] if p["loginName"].startswith("old-")]
    check(len(old)==3 and all(p["roleHeld"] for p in old), "legacy holds including linked withdrawal")
    for p in old:
        lead.call("people/"+p["id"]+"/roles", dict(systemRole="member",businessRoles=["product"],
                  reason="held",confirmed=True), key=random_key(),seq=p["seq"],error=(503,"HOLD_REQUIRED"))


def main():
    run("python3", "-B", "dev/check-problems.py")
    run("python3", "-B", "dev/test-problems.py")
    with tempfile.TemporaryDirectory() as tmp, database() as (query, mapped, owner, runtime):
        root = Path(tmp)
        deploy = random_key()
        (root / "permit").write_text(deploy)
        env = {**os.environ, "SUNMAO_IDENTITY_PORT": mapped, "SUNMAO_IDENTITY_DB": "postgres",
               "SUNMAO_ORG": "17", "SUNMAO_IDENTITY_PASSWORD": runtime, "SUNMAO_DEPLOYMENT": deploy,
               "SUNMAO_LOOPBACK_HTTP": "true", "SUNMAO_IDENTITY_DIR": tmp}
        migrate = {**env, "SUNMAO_MIGRATOR": "postgres", "SUNMAO_MIGRATOR_PASSWORD": owner}
        run(*JAVA, "identity-migrate", env=migrate)
        run(*JAVA, "identity-validate", env=migrate)
        query("CREATE DATABASE before_init TEMPLATE postgres", db="template1")
        password = random_key()
        init = {**env, "SUNMAO_OPERATOR": "verification", "SUNMAO_INITIAL_LOGIN": "lead",
                "SUNMAO_INITIAL_NAME": "验收管理员", "SUNMAO_INITIAL_PASSWORD": password}
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            attempts = list(pool.map(lambda _: subprocess.run([*JAVA, "identity-init"], env=init,
                                                               capture_output=True), range(2)))
        check(sum(r.returncode == 0 for r in attempts) == 1, "only one initializer")
        check(not (root/"permit").exists() and (root/"consumed").exists(), "closed initializer")
        query("CREATE DATABASE old_snapshot TEMPLATE postgres", db="template1")
        run("mvn", "-ntp", "-f", "backend/pom.xml", "-Pidentity-it", "verify", env=env)

        def sql(statement, **kwargs):
            return query("SET search_path=iam,pg_catalog; " + statement, **kwargs)

        def node(stack, name):
            p = port()
            base = "http://127.0.0.1:" + p
            stack.enter_context(server([*JAVA, "--spring.profiles.active=identity", "--server.port=" + p],
                                       env, root/name, base + "/api/v1/session"))
            return base

        with contextlib.ExitStack() as stack:
            a = node(stack, "first")
            b = node(stack, "second")
            current = exercise(a, b, sql, password)
            for log in [root/"first", root/"second"]:
                text = log.read_text()
                check(all(value not in text for value in ("private-verification-marker", password, current)),
                      "sensitive marker appeared in application log")
            ui_port = port()
            ui = "http://127.0.0.1:" + ui_port
            stack.enter_context(server(["node", "frontend/node_modules/vite/bin/vite.js", "frontend",
                                        "--mode", "identity", "--port", ui_port],
                                       {**os.environ, "SUNMAO_BACKEND_PORT": a.rsplit(":", 1)[1]}, root/"vite", ui))
            run("node", "frontend/identity/verify.mjs", env={**os.environ, "SUNMAO_UI": ui,
                                                           "SUNMAO_TEST_PASSWORD": current})
            # A readable but read-only external directory must not restore the old login.
            administrator = Client(a)
            administrator.login("lead", current)
            other = Client(b)
            other.login("lead", current)
            root.chmod(0o500)
            try:
                administrator.call("session/logout", {}, error=(503, "HOLD_REQUIRED"))
            finally:
                root.chmod(0o700)
            check(administrator.call("session", node=b)["state"] == "anonymous", "read-only intent storage")
            check(other.call("session", node=a)["state"] == "authenticated", "independent session kept")
            check(sql("SELECT count(*) FROM audit_hold WHERE org_id=17") == "4", "distinct held scopes")
            old_holds(other, sql)
            # A new out-of-band generation simulates loss of the writer before DB commit.
            saved = (root/"current").read_bytes()
            fields = saved.decode().splitlines()
            fields[2], fields[1] = fields[1], random_key()
            (root/"current").write_text("\n".join(fields))
            for base in [a, b]:
                try:
                    Client(base)
                    raise AssertionError("divergent checkpoint was accepted")
                except AssertionError as e:
                    check(e.args[0] == ("session", 503, "HOLD_REQUIRED"), "both nodes must stop")
        # Only the disposable test fixture is restored, with all processes stopped.
        (root/"current").write_bytes(saved)
        holds = sql("""SELECT h.public_id FROM audit_hold h
            LEFT JOIN iam_access_basis b ON b.org_id=h.org_id AND b.public_id::text=h.resource_key
            LEFT JOIN iam_account a ON a.org_id=b.org_id AND a.id=b.target_user_id
            WHERE h.org_id=17 ORDER BY a.login_name,
              CASE WHEN a.login_name='old-first' THEN b.purpose='reviewer' ELSE b.purpose='writer' END,
              h.recorded_at""").splitlines()
        check(len(holds)==9, "all old and new holds")
        for hold in holds:
            review = {**migrate, "SUNMAO_REVIEW_LOGIN":"lead", "SUNMAO_REVIEW_PASSWORD":current,
                      "SUNMAO_REVIEW_REF":random_key(), "SUNMAO_HOLD_REF":hold}
            run(*JAVA, "identity-resolve", env=review)
            duplicate = subprocess.run([*JAVA, "identity-resolve"], env=review, capture_output=True)
            check(duplicate.returncode and b"NOT_FOUND" in duplicate.stderr, "resolution cannot repeat")
        check(sql("""SELECT count(*) FROM audit_resolution r JOIN audit_hold h
                  ON (r.org_id,r.hold_ref)=(h.org_id,h.public_id) JOIN audit_success s
                  ON (r.org_id,r.success_ref)=(s.org_id,s.public_id) WHERE h.org_id=17 AND s.action='resolveHold'""") == "9",
              "hold and resolution audit retained")
        check(sql("SELECT enabled FROM iam_account WHERE login_name='preset1' AND org_id=17") == "f",
              "resolution must apply the restriction")
        for db in ["before_init", "old_snapshot", "postgres"]:
            denied = subprocess.run([*JAVA, "identity-init"], env={**init, "SUNMAO_IDENTITY_DB": db},
                                    stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            check(denied.returncode and b"HOLD_REQUIRED" in denied.stderr, "old or repeated init")
            if db != "postgres":
                refused = subprocess.run([*JAVA, "--spring.profiles.active=identity", "--server.port=0"],
                                         env={**env, "SUNMAO_IDENTITY_DB": db}, capture_output=True, timeout=15)
                check(refused.returncode and b"HOLD_REQUIRED" in refused.stdout + refused.stderr, "backup rejection")
        run(*JAVA, "identity-migrate", env=migrate)
        with contextlib.ExitStack() as stack:
            endpoint = node(stack, "restored")
            check(administrator.call("session", node=endpoint)["state"] == "anonymous", "resolved logout stays closed")
            restored = Client(endpoint)
            check(restored.login("lead", current)["state"] == "authenticated", "restart")
            held = next(p for p in restored.call("identity/work")["people"] if p["loginName"] == "preset1")
            deputy = next(p for p in restored.call("identity/work")["people"] if p["loginName"] == "deputy")
            check(not deputy["roleHeld"] and not deputy["admin"] and not deputy["businessRoles"],
                  "resolution withdraws all requested roles without granting new ones")
            check(not held["held"] and not held["enabled"], "hold resolved to a real disable")
            people = restored.call("identity/work")["people"]
            check(all(not p["roleHeld"] for p in people if p["loginName"].startswith("old-")),
                  "legacy holds resolve in both orders")
            path = "people/" + held["id"]
            change = dict(systemRole="member",businessRoles=[],reason="offboarding",confirmed=True)
            restored.call(path+"/roles", {**change,"businessRoles":["project"]},key=random_key(),
                          seq=held["seq"],error=(403,"ACCESS_DENIED"))
            restored.call(path+"/roles", change,key=random_key(),seq=held["seq"])
            remaining = restored.call(path)
            check(not remaining["enabled"], "role removal never re-enabled the account")
            removal = restored.decide(held["id"], "remove", remaining["seq"])
            restored.call(path+"/remove",dict(confirmed=True,approvalRef=removal),seq=remaining["seq"])
            restored.call(path,error=(404,"NOT_FOUND"))
        print("Legacy hold order and continuous disabled offboarding passed")
        check(sql("SELECT count(*) FROM audit_success WHERE org_id=17 AND action='bootstrap'") == "1", "sealed once")
        print("Restart, validate, older snapshots and incomplete checkpoint passed")


if __name__ == "__main__":
    main()
