#!/usr/bin/env bash
# Canlı sunucuyu (Docker'sız kurulum) tek komutla günceller.
# Sıra: yedek → git pull → backend derleme → göç + izin kataloğu + API yetkileri
#       → servis yeniden başlatma + sağlık kontrolü → ön yüz derleme ve yayın
#       → Nginx kuralları (eksikse eklenir) → göç değiştiyse yedek geri yükleme provası.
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
NGINX_DOSYA="${NGINX_DOSYA:-/etc/nginx/sites-available/anket}" # etkin dosya (anket.conf DEĞİL)
# Prova geçici veritabanı açar: postgres kullanıcısıyla yerel soketten bağlanılır
PROVA_ADMIN_URL="${PROVA_ADMIN_URL:-postgresql:///postgres}"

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
  adim "1/8 Yedek"
  [[ -s "$PGPASS_DOSYA" ]] || hata "$PGPASS_DOSYA yok. Yedeksiz devam için: --yedeksiz"
  PGHOST=127.0.0.1 PGUSER=anket_migrator PGDATABASE=anket PGPASSFILE="$PGPASS_DOSYA" \
    bash "$KOK/deploy/backup/backup-db.sh"
else
  adim "1/8 Yedek ATLANDI (--yedeksiz)"
fi

# --- 2. Kod ---
adim "2/8 git pull"
cd "$KOK"
ESKI_SURUM="$(git rev-parse HEAD)"
git pull --ff-only
git log -1 --oneline
# Göç / yetki / yedek betiği değiştiyse sonda yedek geri yükleme provası yapılır
SEMA_DEGISTI="$(git diff --name-only "$ESKI_SURUM" HEAD -- backend-nest/src/db/sql docker/db-grants.sql deploy/backup | wc -l)"

# --- 3. Backend derleme ---
adim "3/8 Backend derleme"
cd "$KOK/backend-nest"
npm ci --no-audit --no-fund
npm run build

# --- 4. Göç + izin kataloğu + API yetkileri (anket_migrator ile) ---
# DATABASE_URL ortamdan verilir; --env-file içindeki anket_api adresini ezmez, ortam önceliklidir.
adim "4/8 Göç, izin kataloğu, yetkiler"
DATABASE_URL="$MIG_URL" node --env-file=.env dist/db/scripts/migrator.js
DATABASE_URL="$MIG_URL" node --env-file=.env dist/db/seeds/seed-permissions.js
# Parola komut satırında görünmesin diye psql pgpass yerine PGPASSWORD ile bağlanır.
PGPASSWORD="$MIG_PW" psql -X -h 127.0.0.1 -U anket_migrator -d anket \
  -v ON_ERROR_STOP=1 -q -f "$KOK/docker/db-grants.sql"
unset MIG_PW MIG_URL

# --- 5. Servis ---
adim "5/8 Servis yeniden başlatılıyor"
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
  adim "6/8 Ön yüz derleme ve yayın"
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
  adim "6/8 Ön yüz ATLANDI (--onyuzsuz)"
fi

# --- 7. Nginx: belgeyi (PDF) tarayıcıda açma kuralı (rapor + doldurma ekranı) ---
# Genel CSP'deki object-src 'none' Chrome'un PDF görüntüleyicisini engeller; bu yol için ayrı kural gerekir.
# Kural yoksa deploy/nginx/anket.conf.example'dan alınıp canlı porta uyarlanır ve /api/auth kuralının önüne
# eklenir. nginx -t geçmezse eski dosya geri konur; güncelleme durmaz, uyarı verir.
adim "7/8 Nginx kuralları"
NGINX_UYARI=""
if [[ ! -f "$NGINX_DOSYA" ]]; then
  NGINX_UYARI="$NGINX_DOSYA yok"
elif grep -qF '|f/[^/]+/documents/[^/]+/[^/]+)/view$' "$NGINX_DOSYA"; then
  echo "Belge görüntüleme kuralı güncel."
elif ! grep -q 'location ~ \^/api/auth/' "$NGINX_DOSYA"; then
  NGINX_UYARI="ekleme yeri (location ~ ^/api/auth/) bulunamadı"
else
  NGINX_YEDEK="/root/nginx-anket.yedek-$(date +%Y%m%d-%H%M%S)"
  cp -p "$NGINX_DOSYA" "$NGINX_YEDEK"
  BLOK="$(mktemp)"
  TEMIZ="$(mktemp)"
  # Örnekteki blok: açıklama satırından bloğun kapanışına kadar; port canlıdakiyle değişir
  awk '/# Belgeyi tarayıcıda açma/{al=1} al{print} al && /^    }$/{exit}' \
    "$KOK/deploy/nginx/anket.conf.example" | sed "s#127.0.0.1:3000#127.0.0.1:${PORT}#" > "$BLOK"
  # Eski sürüm (yalnız rapor PDF'i) varsa çıkarılır: açıklamasından bloğun kapanışına ve ardındaki boş satıra kadar
  awk '/(# Raporda PDF belgesini tarayıcıda açma|location ~ \^\/api\/reports\/.*\/documents\/.*\/view\$)/{atla=1}
       atla==2 && /^[[:space:]]*$/{atla=0; next}
       atla==2{atla=0}
       atla==1{ if ($0 ~ /^    }$/) atla=2; next }
       {print}' "$NGINX_YEDEK" > "$TEMIZ"
  if [[ ! -s "$BLOK" ]]; then
    NGINX_UYARI="örnek dosyada blok bulunamadı"
  else
    awk -v blok="$BLOK" '/(# Giriş, parola sıfırlama|location ~ \^\/api\/auth\/)/ && !yapildi { while ((getline s < blok) > 0) print s; print ""; yapildi=1 } {print}' \
      "$TEMIZ" > "$NGINX_DOSYA"
    if nginx -t; then
      systemctl reload nginx
      echo "Belge görüntüleme kuralı yazıldı (eski dosya: $NGINX_YEDEK)."
    else
      cp -p "$NGINX_YEDEK" "$NGINX_DOSYA"
      NGINX_UYARI="nginx -t geçmedi, eski dosya geri kondu"
    fi
  fi
  rm -f "$BLOK" "$TEMIZ"
fi
[[ -n "$NGINX_UYARI" ]] && echo "UYARI: Nginx belge kuralı yazılamadı ($NGINX_UYARI). Elle ekleyin: deploy/nginx/anket.conf.example"

# --- 8. Yedek geri yükleme provası (yalnız göç / yetki / yedek betiği değiştiyse) ---
# Yeni şemayla alınan yedeğin gerçekten geri yüklendiği geçici bir veritabanında denenir; canlıya dokunmaz.
# Prova başarısız olursa güncelleme geri alınmaz ama betik hata koduyla biter (günlüğe bakın).
if [[ "$SEMA_DEGISTI" -gt 0 ]]; then
  adim "8/8 Yedek geri yükleme provası (şema değişti)"
  [[ -s "$PGPASS_DOSYA" ]] || hata "$PGPASS_DOSYA yok; prova için yedek alınamadı."
  PGHOST=127.0.0.1 PGUSER=anket_migrator PGDATABASE=anket PGPASSFILE="$PGPASS_DOSYA" \
    bash "$KOK/deploy/backup/backup-db.sh"
  SON_YEDEK="$(ls -1t /var/backups/anket/anket_*.dump | head -1)"
  # Yedek yalnız root'a açık: postgres'in okuyacağı geçici kopya
  PROVA_DIZIN="$(mktemp -d)"
  chmod 711 "$PROVA_DIZIN"
  install -o postgres -m 600 "$SON_YEDEK" "$PROVA_DIZIN/prova.dump"
  # Betik de kopyalanır: kod klasörü umask 077 ile postgres'e kapalı olabilir; bash ile çağrılır, çalıştırma izni gerekmez
  install -o postgres -m 600 "$KOK/deploy/backup/restore-test.sh" "$PROVA_DIZIN/restore-test.sh"
  [[ -f "$SON_YEDEK.sha256" ]] && (cd "$(dirname "$SON_YEDEK")" && sha256sum -c "$(basename "$SON_YEDEK").sha256")
  if (cd / && sudo -u postgres env ADMIN_DATABASE_URL="$PROVA_ADMIN_URL" bash "$PROVA_DIZIN/restore-test.sh" "$PROVA_DIZIN/prova.dump"); then
    rm -rf "$PROVA_DIZIN"
    echo "Prova başarılı: $SON_YEDEK"
  else
    rm -rf "$PROVA_DIZIN"
    hata "Yedek geri yükleme provası BAŞARISIZ: $SON_YEDEK (güncelleme uygulandı; yedeği inceleyin)"
  fi
else
  adim "8/8 Yedek geri yükleme provası gerekmedi (şema değişmedi)"
fi

adim "Güncelleme tamamlandı"
