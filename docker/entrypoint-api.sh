#!/bin/sh
# Her açılışta eksik göçleri uygular ve izin kataloğunu günceller.
set -eu
node dist/db/scripts/migrator.js
node dist/db/seeds/seed-permissions.js
exec node dist/main.js
