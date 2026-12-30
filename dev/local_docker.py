"""Resolve one local engine for a disposable verification run, including cleanup."""
import os
import subprocess


def local_docker():
    env = os.environ.copy()
    override = env.pop("DOCKER_HOST", None)
    endpoint = subprocess.check_output(
        ["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
        env=env, text=True, timeout=10,
    ).strip()
    if not endpoint.startswith("unix:///") or not endpoint[8:].strip("/") or "\n" in endpoint:
        raise SystemExit("Use a local Docker context with a Unix socket.")
    if override and override != endpoint:
        raise SystemExit("DOCKER_HOST conflicts with the selected Docker context.")
    # DOCKER_CONTEXT may otherwise override even an explicit CLI host.
    env.pop("DOCKER_CONTEXT", None)
    return ["docker", "--host", endpoint], env
