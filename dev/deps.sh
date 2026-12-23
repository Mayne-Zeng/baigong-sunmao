#!/bin/sh
set -eu
cd -P "$(dirname "$0")"
fail() { echo "$*" >&2; exit 1; }

case "${1:-}" in
  up|down|status|check) ;;
  *) fail 'Usage: dev/deps.sh up|status|check|down' ;;
esac

# Pin the actual client and Compose to one local daemon, independent of shell overrides.
socket=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
case "$socket" in unix:///*) ;; *) fail 'Use a local Docker context.' ;; esac
[ "${DOCKER_HOST:-$socket}" = "$socket" ] || fail 'DOCKER_HOST conflicts with the selected context.'
unset DOCKER_HOST DOCKER_CONTEXT COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_ENV_FILES COMPOSE_REMOVE_ORPHANS
export COMPOSE_DISABLE_ENV_FILE=1
workspace=$(pwd -P)
digest=$(printf '%s' "$workspace" | shasum -a 256)
SUNMAO_WORKSPACE="sunmao-pub-$(printf '%.12s' "$digest")"
export SUNMAO_WORKSPACE
[ "${#SUNMAO_WORKSPACE}" -eq 23 ] || fail 'Invalid workspace key.'
engine() { docker --host "$socket" "$@"; }
compose() { engine compose --env-file /dev/null -p "$SUNMAO_WORKSPACE" -f compose.yaml "$@"; }

# A project label alone is not proof of ownership. Check even after a previous down.
owned() {
  [ "$1" = "$SUNMAO_WORKSPACE" ] || fail "Resource belongs to another workspace: $2"
  [ -d .local ] || fail "Existing resource without local credentials: $2"
}
containers=$(engine ps -aq --filter "label=com.docker.compose.project=$SUNMAO_WORKSPACE")
for id in $containers; do
  label=$(engine inspect --format '{{index .Config.Labels "dev.baigong.sunmao.workspace"}}' "$id")
  owned "$label" "$id"
  dir=$(engine inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id")
  [ "$dir" = "$workspace" ] || fail 'Different Compose working directory.'
done
volumes=$(engine volume ls -q)
for v in "$SUNMAO_WORKSPACE-pg17" "$SUNMAO_WORKSPACE-redis7"; do
  if printf '%s\n' "$volumes" | grep -Fxq "$v"; then
    label=$(engine volume inspect --format '{{index .Labels "dev.baigong.sunmao.workspace"}}' "$v")
    owned "$label" "$v"
  fi
done
network="${SUNMAO_WORKSPACE}_default"
networks=$(engine network ls --format '{{.Name}}')
if printf '%s\n' "$networks" | grep -Fxq "$network"; then
  label=$(engine network inspect --format '{{index .Labels "dev.baigong.sunmao.workspace"}}' "$network")
  owned "$label" "$network"
fi

case "$1" in
  up)
    if [ ! -e .local ]; then
      umask 077
      mkdir .local
      openssl rand -hex 32 > .local/pg-password
      secret=$(openssl rand -hex 32)
      printf 'requirepass %s\n' "$secret" > .local/redis.conf
      # Bind-mounted files must be readable by the container users; the host directory is private.
      chmod 644 .local/pg-password .local/redis.conf
    fi
    grep -Eq '^[0-9a-f]{64}$' .local/pg-password
    grep -Eq '^requirepass [0-9a-f]{64}$' .local/redis.conf
    compose up -d --wait --wait-timeout 75
    ;;
  status) compose ps ;;
  check)
    [ -n "$containers" ] || fail 'No project containers. Run dev/deps.sh up.'
    [ "$(compose port postgres 5432)" = '127.0.0.1:15432' ] || fail 'Local PostgreSQL is not running on the expected port.'
    [ "$(compose port redis 6379)" = '127.0.0.1:16379' ] || fail 'Local Redis is not running on the expected port.'
    ;;
  down)
    [ -n "$containers" ] || fail 'No containers from this workspace.'
    compose down
    ;;
esac
