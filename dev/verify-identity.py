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
        if body is not None and csrf:
            headers["X-CSRF-TOKEN"] = self.token
        if key:
            headers["Idempotency-Key"] = key
        if seq is not None:
            headers["If-Match"] = f'"{seq}"'
        req = urllib.request.Request((node or self.base) + "/api/v1/" + path,
                                     None if body is None else json.dumps(body).encode(), headers)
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
    lead.call("session/login", {}, csrf=False, error=(403, "CSRF_INVALID"))
    check(lead.login("lead", password)["state"] == "change_only", "first login")
    lead.call("identity/work", error=(403, "ACCESS_DENIED"))
    updated = random_key()
    person = lead.call("session/password", dict(newPassword=updated))["personId"]
    check(all(c.has_nonstandard_attr("HttpOnly") for c in lead.jar), "cookie protection")
    check(lead.call("session", node=b)["personId"] == person, "same user on node B")
    Client(b).login("lead", password, error=(403, "ACCESS_DENIED"))
    peer = Client(b)
    peer.login("lead", updated)
    initial = random_key()
    create = dict(loginName="preset1", initialPassword=initial, displayName="Preset", kind="preset", ownerRef="owner-a")
    target = lead.call("people", create)["id"]
    peer.call("people", create, error=(409, "DUPLICATE"))
    Client(a).login("preset1", initial, "preset", error=(403, "ENTRY_CLOSED"))
    Client(a).login("preset1", initial, error=(403, "ACCESS_DENIED"))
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
    grant = dict(roleKey="writer", scopeRef="workspace", basisId=peer.decide(target, "writer", 2))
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
    reset = dict(action="reset", approvalRef=peer.decide(target, "reset", 3),
                 ownerRef="owner-a", initialPassword=random_key())
    peer.call(path + "/actions", reset, seq=3)
    check(user.call("session")["state"] == "anonymous", "reset invalidation")
    user.login("preset1", reset["initialPassword"], "preset")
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
    sql("UPDATE iam_role_grant SET user_id=(SELECT id FROM iam_account WHERE org_id=17 AND login_name='lead') WHERE org_id=17 AND role_key='writer'", fail="foreign key")
    sql("UPDATE iam_role_grant SET scope_ref='other' WHERE org_id=17 AND role_key='writer'", fail="foreign key")
    sql("UPDATE iam_role_grant SET role_key='admin' WHERE org_id=17 AND role_key='writer'", fail="foreign key")
    sql("UPDATE iam_login_policy SET decision_ref=gen_random_uuid() WHERE org_id=17", fail="foreign key")
    # Losing administration removes visibility of even the original writer's receipts.
    secret = random_key()
    deputy = lead.call("people", dict(loginName="deputy", displayName="Deputy", kind="personal",
                                       initialPassword=secret, ownerRef="owner-b"))["id"]
    roles = "people/" + deputy + "/roles"
    grant_admin = dict(roleKey="admin", scopeRef="workspace", basisId=lead.decide(deputy, "admin", 1))
    lead.call(roles, grant_admin, key=random_key(), seq=1)
    delegate = Client(b)
    delegate.login("deputy", secret)
    delegate.call("session/password", dict(newPassword=random_key()))
    check(delegate.call("commands/lookup", lookup)["state"] == "unknown", "other administrator isolation")
    saved = dict(operationId="setPolicy", key=random_key(), scope="collection.setPolicy")
    close = dict(presetEnabled=False, decisionRef=delegate.decide("policy", "close", 4))
    delegate.call("login-policy", close, key=saved["key"], seq=4)
    check(delegate.call("commands/lookup", saved)["state"] == "committed", "receipt owner")
    lead.call(roles, dict(roleKey="member", scopeRef="workspace", basisId=lead.decide(deputy, "member", 3)),
              key=random_key(), seq=3)
    delegate.call("commands/lookup", saved, error=(403, "ACCESS_DENIED"))
    delegate.call("login-policy", close, key=saved["key"], seq=4, error=(403, "ACCESS_DENIED"))
    lead.call("login-policy", dict(presetEnabled=True, decisionRef=lead.decide("policy", "open", 5)),
              key=random_key(), seq=5)
    sql("UPDATE iam_session SET expires_at=clock_timestamp() WHERE org_id=17 AND ended_at IS NULL")
    check(lead.call("session", node=b)["state"] == "anonymous", "expiry across nodes")
    print("B02/B01/B03 two nodes, transaction contention, recovery, roles and audit passed", flush=True)
    return updated


def main():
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
            check(sql("SELECT count(*) FROM audit_hold WHERE org_id=17") == "2", "distinct held scopes")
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
        holds = sql("SELECT public_id FROM audit_hold WHERE org_id=17 ORDER BY recorded_at").splitlines()
        for hold in holds:
            review = {**migrate, "SUNMAO_REVIEW_LOGIN":"lead", "SUNMAO_REVIEW_PASSWORD":current,
                      "SUNMAO_REVIEW_REF":random_key(), "SUNMAO_HOLD_REF":hold}
            run(*JAVA, "identity-resolve", env=review)
            duplicate = subprocess.run([*JAVA, "identity-resolve"], env=review, capture_output=True)
            check(duplicate.returncode and b"NOT_FOUND" in duplicate.stderr, "resolution cannot repeat")
        check(sql("""SELECT count(*) FROM audit_resolution r JOIN audit_hold h
                  ON (r.org_id,r.hold_ref)=(h.org_id,h.public_id) JOIN audit_success s
                  ON (r.org_id,r.success_ref)=(s.org_id,s.public_id) WHERE h.org_id=17 AND s.action='resolveHold'""") == "2",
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
            check(not held["held"] and not held["enabled"], "hold resolved to a real disable")
        check(sql("SELECT count(*) FROM audit_success WHERE org_id=17 AND action='bootstrap'") == "1", "sealed once")
        print("Restart, validate, older snapshots and incomplete checkpoint passed")


if __name__ == "__main__":
    main()
