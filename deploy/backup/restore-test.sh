#!/usr/bin/env bash
# Özbağ Anket Sistemi — Yedek geri yükleme provası (ayda en az 1 kez çalıştırılmalı)
#
# Kullanım:
#   ADMIN_DATABASE_URL="postgres://postgres:sifre@127.0.0.1:5432/postgres" \
#   ./restore-test.sh /var/backups/anket/anket_2026-12-02_023000.dump
#
# Bu betik geçici, boş bir veritabanı oluşturur; yedeği içine yükler; temel şema/göç/tablo
# kontrollerini yapar ve çıkışta geçici veritabanını SİLER. Canlı veritabanına DOKUNMAZ.

set -euo pipefail

DUMP_FILE="${1:-}"
if [[ -z "${DUMP_FILE}" || ! -f "${DUMP_FILE}" ]]; then
  echo "Kullanım: ADMIN_DATABASE_URL=... $0 <yedek.dump>" >&2
  exit 1
fi

if [[ -z "${ADMIN_DATABASE_URL:-}" ]]; then
  echo "HATA: Geçici veritabanı açmak için ADMIN_DATABASE_URL tanımlı olmalıdır (ör. .../postgres)." >&2
  exit 1
fi

# Varsa SHA-256 doğrulaması yap
if [[ -f "${DUMP_FILE}.sha256" ]]; then
  echo "[1/5] SHA-256 bütünlük kontrolü..."
  sha256sum -c "${DUMP_FILE}.sha256"
fi

DRILL_DB="anket_restore_drill_$(date +%s)"
if [[ "${2:-}" == "--verify-photo" ]]; then
  : "${PHOTO_DRILL_FILE:?Fotoğraf doğrulama dosyası gerekli}"
  DRILL_DB="${DRILL_DB}_test"
fi
# ADMIN_DATABASE_URL sonundaki DB adını (varsa ?sslmode=... gibi sorgu parametrelerini koruyarak) değiştir
URL_NO_QS="${ADMIN_DATABASE_URL%%\?*}"
URL_QS=""
if [[ "${ADMIN_DATABASE_URL}" == *"?"* ]]; then
  URL_QS="?${ADMIN_DATABASE_URL#*\?}"
fi
BASE_URL="${URL_NO_QS%/*}"
DRILL_URL="${BASE_URL}/${DRILL_DB}${URL_QS}"

# Parola süreç argümanında (ps aux) görünmesin diye URL'den ayırıp PGPASSWORD ile aktar
strip_url_password() {
  local raw="$1"
  if [[ "${raw}" =~ ^([a-zA-Z0-9+.-]+://[^:/@]+):([^@]*)@(.+)$ ]]; then
    export PGPASSWORD="${BASH_REMATCH[2]}"
    printf '%s@%s' "${BASH_REMATCH[1]}" "${BASH_REMATCH[3]}"
  else
    printf '%s' "${raw}"
  fi
}

SAFE_ADMIN_URL="$(strip_url_password "${ADMIN_DATABASE_URL}")"
SAFE_DRILL_URL="$(strip_url_password "${DRILL_URL}")"

cleanup() {
  echo "[5/5] Geçici veritabanı temizleniyor: ${DRILL_DB}"
  psql -X -d "${SAFE_ADMIN_URL}" -v ON_ERROR_STOP=1 -q -c \
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DRILL_DB}' AND pid <> pg_backend_pid();" \
    > /dev/null 2>&1 || true
  psql -X -d "${SAFE_ADMIN_URL}" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS \"${DRILL_DB}\";" > /dev/null 2>&1 || true
}

echo "[2/5] Geçici veritabanı oluşturuluyor: ${DRILL_DB}"
psql -X -d "${SAFE_ADMIN_URL}" -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE \"${DRILL_DB}\";"
trap cleanup EXIT

echo "[3/5] Yedek yükleniyor: ${DUMP_FILE}"
pg_restore --no-owner --no-acl --exit-on-error --dbname="${SAFE_DRILL_URL}" "${DUMP_FILE}"

echo "[4/5] Temel tablo ve göç doğrulaması..."
psql -X -d "${SAFE_DRILL_URL}" -v ON_ERROR_STOP=1 -At <<'SQL'
SELECT 'son_goc=' || coalesce((SELECT filename FROM public.schema_migrations ORDER BY filename DESC LIMIT 1), 'YOK');
SELECT 'goc_sayisi=' || count(*) FROM public.schema_migrations;
SELECT 'kiraci_sayisi=' || count(*) FROM sys.tenants;
SELECT 'kullanici_sayisi=' || count(*) FROM iam.users;
SELECT 'kisi_sayisi=' || count(*) FROM people.persons;
SELECT 'anket_sayisi=' || count(*) FROM survey.surveys;
SELECT 'yanit_sayisi=' || count(*) FROM resp.responses;
SELECT 'denetim_sayisi=' || count(*) FROM audit.log;
SQL

if [[ "${2:-}" == "--verify-photo" ]]; then
  echo "Geri yüklenen veritabanında rapor fotoğrafı doğrulanıyor..."
  DATABASE_URL="${DRILL_URL}" PHOTO_DRILL_RESTORE=1 \
    npm --prefix frontend run test:e2e:live -- 02-anket-uctan-uca
fi

echo "BAŞARILI: Yedek temiz biçimde geri yüklendi ve doğrulandı."

