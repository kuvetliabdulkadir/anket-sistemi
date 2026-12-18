#!/usr/bin/env bash
# Özbağ Anket Sistemi — Günlük PostgreSQL yedekleme betiği
#
# Kullanım (parolayı süreç listesinde göstermemek için .pgpass veya PG* ortam değişkenleri önerilir):
#   PGHOST=127.0.0.1 PGPORT=5432 PGUSER=anket_backup PGDATABASE=anket PGPASSFILE=/etc/anket/pgpass \
#   BACKUP_DIR="/var/backups/anket" \
#   RETENTION_DAYS=30 \
#   ./backup-db.sh
#
#   Alternatif (DATABASE_URL içindeki parola süreç argümanından sıyrılıp PGPASSWORD ile aktarılır):
#   DATABASE_URL="postgres://anket_backup:sifre@127.0.0.1:5432/anket" ./backup-db.sh
#
# ÖNEMLİ:
# - Yedekler bu sunucunun DIŞINDAKİ bir ortama (ayrı sunucu / NAS / S3 vb.) kopyalanmalıdır.
# - APP_ENCRYPTION_KEY veritabanı yedeğinden AYRI, güvenli bir yerde saklanmalıdır.
#   Anahtar olmadan bu yedekteki şifreli telefonlar, TOTP sırları, ham yorumlar ve kanal şifreleri açılamaz.
# - Zamanlama önerisi: gece 02:30 (uygulamanın 03:00 saklama temizliğinden önce) veya 03:30.

set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/var/backups/anket}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"

if [[ -z "${DATABASE_URL:-}" && -z "${PGDATABASE:-}" ]]; then
  echo "HATA: DATABASE_URL veya PGDATABASE tanımlı değil." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"
OUT_FILE="${BACKUP_DIR}/anket_${STAMP}.dump"
TMP_FILE="${OUT_FILE}.tmp"

cleanup() {
  rm -f "${TMP_FILE}"
}
trap cleanup EXIT

echo "[$(date -Is)] Yedekleme başlıyor -> ${OUT_FILE}"

if [[ -n "${DATABASE_URL:-}" ]]; then
  # Parola süreç listesinde (ps aux) görünmesin diye URL'den ayırıp PGPASSWORD ile aktar
  SAFE_DB_URL="${DATABASE_URL}"
  if [[ "${DATABASE_URL}" =~ ^([a-zA-Z0-9+.-]+://[^:/@]+):([^@]*)@(.+)$ ]]; then
    export PGPASSWORD="${BASH_REMATCH[2]}"
    SAFE_DB_URL="${BASH_REMATCH[1]}@${BASH_REMATCH[3]}"
  fi
  pg_dump --format=custom --compress=6 --no-owner --no-acl --file="${TMP_FILE}" "${SAFE_DB_URL}"
else
  pg_dump --format=custom --compress=6 --no-owner --no-acl --file="${TMP_FILE}"
fi

# Arşivin okunabilir olduğunu doğrula
if ! pg_restore --list "${TMP_FILE}" > /dev/null; then
  echo "HATA: Oluşan yedek dosyası pg_restore --list doğrulamasından geçemedi!" >&2
  exit 1
fi

mv "${TMP_FILE}" "${OUT_FILE}"
sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"

SIZE="$(du -h "${OUT_FILE}" | awk '{print $1}')"
echo "[$(date -Is)] Yedek tamamlandı: ${OUT_FILE} (${SIZE})"

# Eski yedekleri temizle
if [[ "${RETENTION_DAYS}" =~ ^[0-9]+$ && "${RETENTION_DAYS}" -gt 0 ]]; then
  DELETED="$(find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name 'anket_*.dump' -o -name 'anket_*.dump.sha256' \) -mtime +"${RETENTION_DAYS}" -print -delete | wc -l)"
  echo "[$(date -Is)] ${RETENTION_DAYS} günden eski ${DELETED} dosya silindi."
fi

