"""Run the B04 crash probe with an independently supplied AgentScope Java source tree."""
import argparse
import hashlib
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.request

from local_docker import local_docker

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "dev/durable"
REVISION = "653e23a98a704c3dd2c2b6628e0c3ea788edf285"
INPUTS = "0426fe95746b811dfae8f560a9451d2a24b12e77c7f559da988c649d28c9a8bd"


def libraries(cache, offline):
    for line in (FIXTURE / "libraries.sha256").read_text().splitlines():
        digest, coordinate = line.split()
        group, artifact, version = coordinate.split(":")
        filename = f"{artifact}-{version}.jar"
        location = f"{group.replace('.', '/')}/{artifact}/{version}/{filename}"
        item = Path.home() / ".m2/repository" / location
        if not item.is_file():
            item = cache / filename
        if not item.is_file():
            if offline:
                raise SystemExit(f"Missing offline dependency {coordinate}")
            with urllib.request.urlopen("https://repo.maven.apache.org/maven2/" + location, timeout=60) as source:
                contents = source.read()
            if hashlib.sha256(contents).hexdigest() != digest:
                raise SystemExit(f"Unexpected download for {coordinate}")
            item.write_bytes(contents)
        if hashlib.sha256(item.read_bytes()).hexdigest() != digest:
            raise SystemExit(f"Unexpected library for {coordinate}")
        yield str(item)


def compile_probe(upstream, build, cache, offline):
    schema = upstream / "agentscope-durable/protocol/schema.json"
    files = [schema]
    for module in ("agentscope-durable/durable-runtime",
                   "agentscope-extensions/agentscope-extensions-durable-jdbc"):
        files.extend((upstream / module / "src/main/java").rglob("*.java"))
    sha = hashlib.sha256()
    inputs = []
    for f in sorted(files, key=lambda item: item.relative_to(upstream).as_posix()):
        path = f.relative_to(upstream)
        content = f.read_bytes()
        sha.update(path.as_posix().encode() + b"\x00" + hashlib.sha256(content).digest())
        target = build / ("durable-protocol/schema.json" if f == schema else path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
        if f != schema:
            inputs.append(str(target))
    if sha.hexdigest() != INPUTS:
        raise SystemExit(f"Expected unmodified runtime and JDBC inputs from {REVISION}")
    print(f"Verified {len(files)} runtime, JDBC and protocol inputs from {REVISION}", flush=True)
    business = ROOT / "backend/sunmao-business/src/main/java/cn/mayne/sunmao/ai"
    inputs.extend(str(business / f) for f in ("RunAttempt.java", "RunRecovery.java"))
    inputs.extend(str(f) for f in (ROOT / "backend/sunmao-agentscope/src/durable/java").rglob("*.java"))
    inputs.append(str(FIXTURE / "Probe.java"))
    cp = os.pathsep.join([str(build), *libraries(cache, offline)])
    subprocess.run(["javac", "--release", "25", "-proc:none", "-cp", cp, "-d", str(build), *inputs],
                   check=True, timeout=120)
    return cp


def verify(cp, offline):
    engine, env = local_docker()

    def docker(*args, **kwargs):
        return subprocess.check_output([*engine, *args], text=True, timeout=60,
                                       env={**env, **kwargs}).strip()

    password = secrets.token_hex(24)
    name = "sunmao-durable-" + secrets.token_hex(6)
    label = "cn.mayne.sunmao.probe=" + secrets.token_hex(16)
    try:
        container = docker("run", "--rm", "-d", "--pull=" + ("never" if offline else "missing"),
                           "--name", name, "--label", label, "-p", "127.0.0.1::5432",
                           "-e", "POSTGRES_DB=durable_probe", "-e", "POSTGRES_PASSWORD",
                           "postgres:17-alpine", POSTGRES_PASSWORD=password)
        port = docker("port", container, "5432/tcp").split(":")[-1]
        for _ in range(60):
            if subprocess.run([*engine, "exec", container, "pg_isready", "-h", "127.0.0.1",
                               "-d", "durable_probe", "-U", "postgres"], env=env, timeout=8,
                              stdout=subprocess.DEVNULL).returncode == 0:
                break
            time.sleep(.25)
        else:
            raise SystemExit("Temporary PostgreSQL did not become ready")
        ids = []
        for phase, expected in [("accept", 81), ("complete", 82), ("recover", 0),
                                ("cancel", 0), ("settle", 0), ("retry", 0), ("revoke", 0), ("edit", 0)]:
            result = subprocess.run(["java", "-cp", cp, "Probe", phase, port], env={
                **os.environ, "PROBE_PASSWORD": password}, text=True, stdout=subprocess.PIPE, timeout=40)
            print(result.stdout.strip(), flush=True)
            if result.returncode != expected:
                raise SystemExit(f"{phase}: unexpected exit {result.returncode}")
            if phase in ("accept", "complete", "recover"):
                ids.append(result.stdout.strip().splitlines()[-1].split()[-2:])
        if len(ids[0]) != 2 or ids[0] != ids[1] or ids[1] != ids[2]:
            raise SystemExit("Run or admission changed after restart")
        print("PASS same run, same admission, one publication, pending child, cancellation, rerun, revocation and changed input")
    finally:
        original_error = sys.exc_info()[0]
        try:
            owned = docker("ps", "-aq", "--no-trunc", "--filter", "label=" + label,
                           "--filter", "name=^/" + name + "$")
            if owned:
                docker("rm", "-f", owned)
        except (subprocess.SubprocessError, OSError):
            if original_error is None:
                raise
            print(f"Could not confirm cleanup for {name}", file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Extracted source directory at " + REVISION)
    parser.add_argument("--offline", action="store_true", help="Require locally cached jars")
    args = parser.parse_args()
    cache = ROOT / ".local/durable-probe"
    cache.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="build-", dir=cache) as tmp:
        verify(compile_probe(args.source.resolve(), Path(tmp), cache, args.offline), args.offline)
