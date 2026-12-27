#!/usr/bin/env bash
# Creates the collections, validators and indexes on both MongoDB servers.
# Usage: scripts/init-schema.sh        (the Docker Compose stack must be running)
# Safe to run again after changing schema/init.js.
set -euo pipefail
cd "$(dirname "$0")/.."

for site in dbms1 dbms2; do
  docker compose cp schema/init.js "mongo-${site}:/tmp/init.js" >/dev/null 2>&1
  docker compose exec -T "mongo-${site}" mongosh --quiet --eval "const SITE = '${site}'" /tmp/init.js
done
