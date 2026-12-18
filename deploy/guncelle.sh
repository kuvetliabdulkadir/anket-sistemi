#!/usr/bin/env bash
# Canlı sunucuyu (Docker'sız kurulum) tek komutla günceller.
# Sıra: yedek → git pull → backend derleme → göç + izin kataloğu + API yetkileri
#       → servis yeniden başlatma + sağlık kontrolü → ön yüz derleme ve yayın.
#
# Otomatik yayında GitHub Actions (deploy.yml) bunu `deploy` kullanıcısıyla sudo üzerinden çağırır
# (kurulum: deploy/otomatik-yayin-kur.sh). Günlük: /var/log/anket-guncelle.log
#
# Kullanım (root ile):
#   /opt/anket/deploy/guncelle.sh              # her şey
#   /opt/anket/deploy/guncelle.sh --yedeksiz   # yedek adımını atla
#   /opt/anket/deploy/guncelle.sh --onyuzsuz   # ön yüzü derleme
#
# Gerekenler: /root/.anket_mig_pw (anket_migrator parolası), /root/.pgpass-anket (yedek için),
# frontend/apps/{panel,fill}/.env.production.local (alan adı ayarları).
# Bir adım hata verirse betik durur; sonraki adımlar çalışmaz.

set -euo pipefail
umask 022 # postgres ve nginx dosyaları okuyabilsin

KOK="${KOK:-/opt/anket}"
WEB="${WEB:-/var/www/anket}"
SERVIS="${SERVIS:-anket-api}"
MIG_PW_DOSYA="${MIG_PW_DOSYA:-/root/.anket_mig_pw}"
PGPASS_DOSYA="${PGPASS_DOSYA:-/root/.pgpass-anket}"

YEDEK=1
ONYUZ=1
for arg in "$@"; do
  case "$arg" in
    --yedeksiz) YEDEK=0 ;;
    --onyuzsuz) ONYUZ=0 ;;
    *) echo "Bilinmeyen seçenek: $arg" >&2; exit 1 ;;
  esac
done

adim() { echo; echo "=== [$(date +%H:%M:%S)] $* ==="; }
hata() { echo "HATA: $*" >&2; exit 1; }

# --- Ön kontroller ---
[[ $EUID -eq 0 ]] || hata "root ile çalıştırın."

# Otomatik yayın (GitHub Actions → deploy kullanıcısı → sudo) ile elle çalıştırma çakışmasın:
# ikinci çalıştırma ilkinin bitmesini en çok 20 dk bekler. Her çalıştırma günlüğe de yazılır.
exec 9>/run/anket-guncelle.lock
flock -w 1200 9 || hata "Başka bir güncelleme sürüyor (20 dk beklendi)."
exec > >(tee -a /var/log/anket-guncelle.log) 2>&1
echo; echo "##### $(date '+%Y-%m-%d %H:%M:%S') güncelleme başladı (${SUDO_USER:-root}) #####"
[[ -s "$MIG_PW_DOSYA" ]] || hata "$MIG_PW_DOSYA yok (anket_migrator parolası)."
if [[ $ONYUZ -eq 1 ]]; then
  for app in panel fill; do
    [[ -f "$KOK/frontend/apps/$app/.env.production.local" ]] \
      || hata "frontend/apps/$app/.env.production.local yok (alan adı ayarı)."
  done
fi

MIG_PW="$(tr -d '[:space:]' < "$MIG_PW_DOSYA")"
MIG_URL="postgres://anket_migrator:${MIG_PW}@127.0.0.1:5432/anket"
PORT="$(grep -E '^PORT=' "$KOK/backend-nest/.env" | cut -d= -f2 | tr -d '[:space:]' || true)"
PORT="${PORT:-3000}"

# --- 1. Yedek (tablo sahibi rolüyle; RLS tabloları boş çıkmasın) ---
if [[ $YEDEK -eq 1 ]]; then
  adim "1/6 Yedek"
  [[ -s "$PGPASS_DOSYA" ]] || hata "$PGPASS_DOSYA yok. Yedeksiz devam için: --yedeksiz"
  PGHOST=127.0.0.1 PGUSER=anket_migrator PGDATABASE=anket PGPASSFILE="$PGPASS_DOSYA" \
    "$KOK/deploy/backup/backup-db.sh"
else
  adim "1/6 Yedek ATLANDI (--yedeksiz)"
fi

# --- 2. Kod ---
adim "2/6 git pull"
cd "$KOK"
git pull --ff-only
git log -1 --oneline

# --- 3. Backend derleme ---
adim "3/6 Backend derleme"
cd "$KOK/backend-nest"
npm ci --no-audit --no-fund
npm run build

# --- 4. Göç + izin kataloğu + API yetkileri (anket_migrator ile) ---
# DATABASE_URL ortamdan verilir; --env-file içindeki anket_api adresini ezmez, ortam önceliklidir.
adim "4/6 Göç, izin kataloğu, yetkiler"
DATABASE_URL="$MIG_URL" node --env-file=.env dist/db/scripts/migrator.js
DATABASE_URL="$MIG_URL" node --env-file=.env dist/db/seeds/seed-permissions.js
# Parola komut satırında görünmesin diye psql pgpass yerine PGPASSWORD ile bağlanır.
PGPASSWORD="$MIG_PW" psql -X -h 127.0.0.1 -U anket_migrator -d anket \
  -v ON_ERROR_STOP=1 -q -f "$KOK/docker/db-grants.sql"
unset MIG_PW MIG_URL

# --- 5. Servis ---
adim "5/6 Servis yeniden başlatılıyor"
systemctl restart "$SERVIS"
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" > /dev/null 2>&1; then
    echo "Sağlık kontrolü: $(curl -fsS "http://127.0.0.1:${PORT}/api/health")"
    break
  fi
  [[ $i -eq 30 ]] && hata "API 30 saniyede açılmadı: journalctl -u $SERVIS -n 50"
  sleep 1
done

# --- 6. Ön yüz ---
if [[ $ONYUZ -eq 1 ]]; then
  adim "6/6 Ön yüz derleme ve yayın"
  cd "$KOK/frontend"
  npm ci --no-audit --no-fund
  npm run build
  mkdir -p "$WEB"
  # Önce yeni klasörü hazırla, sonra yer değiştir: yayın anı çok kısa olur.
  for app in panel fill; do
    rm -rf "$WEB/$app.yeni" "$WEB/$app.eski"
    cp -r "apps/$app/dist" "$WEB/$app.yeni"
    [[ -d "$WEB/$app" ]] && mv "$WEB/$app" "$WEB/$app.eski"
    mv "$WEB/$app.yeni" "$WEB/$app"
    rm -rf "$WEB/$app.eski"
  done
else
  adim "6/6 Ön yüz ATLANDI (--onyuzsuz)"
fi

adim "Güncelleme tamamlandı"
