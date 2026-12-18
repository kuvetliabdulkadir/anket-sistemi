#!/usr/bin/env bash
# Otomatik yayın kurulumu (bir kez, root ile). Yaptıkları:
#   1. `deploy` kullanıcısı: parolasız, giriş anahtarı yalnız `sudo guncelle.sh` çalıştırabilir
#      (authorized_keys'te zorunlu komut + sudoers'ta tek komut izni). Anahtar çalınsa bile
#      sunucuda başka bir şey yapılamaz.
#   2. GitHub Actions'ın kullanacağı anahtar çifti üretilir; özel anahtar GitHub Secrets'a yapıştırılır.
#   3. `git pull` için salt okunur GitHub dağıtım anahtarı (deploy key) üretilir, origin SSH'ye çevrilir
#      (adresteki eski token silinir). Bundan sonra pull parola/token sormaz.
# Sonunda GitHub'a girilecek değerler ekrana basılır.
#
# Kullanım:  bash /opt/anket/deploy/otomatik-yayin-kur.sh [SUNUCU_ADRESI]
#   SUNUCU_ADRESI: GitHub'ın bağlanacağı IP ya da alan adı (verilmezse sunucunun ilk IP'si).
set -euo pipefail

KOK="${KOK:-/opt/anket}"
KULLANICI=deploy
HOST="${1:-$(hostname -I | awk '{print $1}')}"
ACTIONS_ANAHTAR=/root/anket-yayin-anahtari   # GitHub Secrets'a yapıştırılınca silinir
GITHUB_ANAHTAR=/root/.ssh/anket_github         # salt okunur dağıtım anahtarı (kalır)

hata() { echo "HATA: $*" >&2; exit 1; }
[[ $EUID -eq 0 ]] || hata "root ile çalıştırın."
[[ -x "$KOK/deploy/guncelle.sh" ]] || hata "$KOK/deploy/guncelle.sh yok ya da çalıştırılabilir değil."

# sudo, PATH'i güvenli listeye indirir: node/npm orada değilse otomatik yayın derleyemez
for k in node npm git psql flock curl; do
  env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin sh -c "command -v $k" >/dev/null \
    || hata "$k sudo'nun PATH'inde yok (/usr/local/bin ya da /usr/bin altında olmalı)."
done

# --- 1. deploy kullanıcısı ---
if ! id "$KULLANICI" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/sh "$KULLANICI"
fi
passwd -l "$KULLANICI" >/dev/null # parolayla giriş yok

SUDOERS=/etc/sudoers.d/anket-deploy
echo "$KULLANICI ALL=(root) NOPASSWD: $KOK/deploy/guncelle.sh" > "$SUDOERS.yeni"
chmod 440 "$SUDOERS.yeni"
visudo -cf "$SUDOERS.yeni" >/dev/null || { rm -f "$SUDOERS.yeni"; hata "sudoers satırı geçersiz."; }
mv "$SUDOERS.yeni" "$SUDOERS"

# --- 2. GitHub Actions anahtarı ---
if [[ ! -f "$ACTIONS_ANAHTAR" ]]; then
  ssh-keygen -q -t ed25519 -N '' -C "github-actions-anket" -f "$ACTIONS_ANAHTAR"
fi
EV="$(getent passwd "$KULLANICI" | cut -d: -f6)"
install -d -m 700 -o "$KULLANICI" -g "$KULLANICI" "$EV/.ssh"
# restrict: yönlendirme, pty, ajan yok; command: gönderilen komut ne olursa olsun yalnız bu çalışır
echo "restrict,command=\"sudo -n $KOK/deploy/guncelle.sh\" $(cat "$ACTIONS_ANAHTAR.pub")" > "$EV/.ssh/authorized_keys"
chown "$KULLANICI:$KULLANICI" "$EV/.ssh/authorized_keys"
chmod 600 "$EV/.ssh/authorized_keys"

# --- 3. git pull için salt okunur dağıtım anahtarı ---
install -d -m 700 /root/.ssh
if [[ ! -f "$GITHUB_ANAHTAR" ]]; then
  ssh-keygen -q -t ed25519 -N '' -C "anket-sunucu-okuma" -f "$GITHUB_ANAHTAR"
fi
if ! grep -q '^Host github-anket$' /root/.ssh/config 2>/dev/null; then
  printf 'Host github-anket\n  HostName github.com\n  User git\n  IdentityFile %s\n  IdentitiesOnly yes\n' \
    "$GITHUB_ANAHTAR" >> /root/.ssh/config
  chmod 600 /root/.ssh/config
fi
# GitHub'ın yayınladığı ed25519 parmak izi: SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU
if ! ssh-keygen -F github.com -f /root/.ssh/known_hosts >/dev/null 2>&1; then
  ssh-keyscan -t ed25519 github.com 2>/dev/null >> /root/.ssh/known_hosts
fi
ssh-keygen -lf /root/.ssh/known_hosts | grep -q '+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU' \
  || hata "github.com parmak izi beklenenle aynı değil; ağ yolunu kontrol edin."

# origin: https://[token@]github.com/sahip/depo(.git) → git@github-anket:sahip/depo.git
ESKI="$(git -C "$KOK" remote get-url origin)"
DEPO="$(echo "$ESKI" | sed -E 's#^(https://([^@/]*@)?github\.com/|git@[^:]+:)##; s#\.git$##')"
git -C "$KOK" remote set-url origin "git@github-anket:${DEPO}.git"

# --- Sunucunun SSH parmak izi (GitHub'ın doğru makineye bağlandığından emin olması için) ---
PORT="$(sshd -T 2>/dev/null | awk '/^port /{print $2; exit}')"
PORT="${PORT:-22}"
HOSTKEY="$(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
if [[ "$PORT" == "22" ]]; then KH="$HOST $HOSTKEY"; else KH="[$HOST]:$PORT $HOSTKEY"; fi

cat <<SON

================ KURULUM TAMAM — GitHub'a girilecekler ================

A) Depo → Settings → Deploy keys → Add deploy key
   Title: anket-sunucu   ·   "Allow write access" İŞARETLEMEYİN
   Key:
$(cat "$GITHUB_ANAHTAR.pub")

B) Depo → Settings → Secrets and variables → Actions → New repository secret
   DEPLOY_HOST          = $HOST
   DEPLOY_PORT          = $PORT
   DEPLOY_KNOWN_HOSTS   = $KH
   DEPLOY_SSH_KEY       = aşağıdaki özel anahtarın TAMAMI (BEGIN ve END satırları dahil):

$(cat "$ACTIONS_ANAHTAR")

C) A'yı ekledikten sonra pull'u deneyin:   git -C $KOK fetch && echo PULL_TAMAM
D) B'yi kaydettikten sonra özel anahtarı sunucudan silin:   shred -u $ACTIONS_ANAHTAR
   (Ortak anahtar $ACTIONS_ANAHTAR.pub kalabilir.)
=======================================================================
SON
