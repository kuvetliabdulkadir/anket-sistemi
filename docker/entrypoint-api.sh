#!/bin/sh
set -eu

case "${1:-api}" in
  migrate)
    node db-grants.mjs --check
    node dist/db/scripts/migrator.js
    node dist/db/seeds/seed-permissions.js
    exec node db-grants.mjs
    ;;
  api)
    node db-grants.mjs --api-check
    exec node dist/main.js
    ;;
  *) exec "$@" ;;
esac
