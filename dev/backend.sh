#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ ! -s dev/.local/pg-password ] || [ ! -s dev/.local/redis.conf ]; then
  echo 'Start the local dependencies first with dev/deps.sh up.' >&2
  exit 1
fi
dev/deps.sh check
set -- backend/sunmao-app/target/sunmao-app-*.jar
if [ "$#" -ne 1 ] || [ ! -f "$1" ]; then
  echo 'Run mvn -f backend/pom.xml clean verify first.' >&2
  exit 1
fi
SUNMAO_PG_PASSWORD=$(cat dev/.local/pg-password)
SUNMAO_REDIS_PASSWORD=$(cut -d' ' -f2 dev/.local/redis.conf)
export SUNMAO_PG_PASSWORD SUNMAO_REDIS_PASSWORD
exec java -jar "$1" --spring.profiles.active=local --server.address=127.0.0.1 --server.port=18080
