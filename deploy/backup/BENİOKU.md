# Yedekleme ve Geri Yükleme Rehberi

Canlı veritabanı için asgari yedekleme ve kurtarma prosedürüdür.

## Altın Kurallar

1. **Günlük yedek:** `backup-db.sh` her gece sabit bir saatte (öneri: **02:30**, uygulamanın 03:00 saklama temizliğinden önce) çalışır.
2. **Sunucu dışı kopya:** Yedekler bu sunucu dışında ikinci bir ortama (ayrı sunucu, NAS veya nesne depolama) aktarılmalıdır; en az **30 gün** saklanır.
3. **`APP_ENCRYPTION_KEY` ayrı saklanır:** Şifreleme anahtarı veritabanı yedeğiyle **aynı klasörde tutulmaz** (şifre kasası / ayrı güvenli ortam). Anahtar kaybolursa şifreli telefonlar, e-postalar, TOTP sırları, ham yorumlar ve kanal şifreleri bir daha çözülemez.
4. **Düzenli geri yükleme provası:** Yedek alınmış olması yetmez; en az ayda bir kez `restore-test.sh` ile boş bir veritabanına yüklenip doğrulanmalıdır (fotoğraf bütünlüğü doğrulaması için `--verify-photo`; haftalık CI provası `.github/workflows/backup-restore.yml` bunu otomatik yürütür).
5. **RLS rol kuralı (`080_tenant_rls.sql` sonrası):** 83 kurum tablosunda PostgreSQL Row-Level Security (RLS) etkindir. `pg_dump` çalıştıran rol tablo sahibi `anket_migrator` ya da `BYPASSRLS` verilmiş, sizin oluşturacağınız ayrı bir yedek rolü (ör. `anket_backup`; depo bu rolü oluşturmaz) olmalıdır; aksi halde `NOBYPASSRLS` uygulama rolüyle (`anket_api`) alınan yedekte RLS tabloları boş çıkar.

## Linux (Cron) Örneği

```bash
chmod 700 /opt/anket/deploy/backup/backup-db.sh /opt/anket/deploy/backup/restore-test.sh
```

`/etc/cron.d/anket-backup` (izin `600`, sahip `root` veya `anket`). Örnekteki `anket_backup` yerine ayrı rol kurmadıysanız `anket_migrator` yazın:

```cron
30 2 * * * anket DATABASE_URL="postgres://anket_backup:<sifre>@127.0.0.1:5432/anket" BACKUP_DIR="/var/backups/anket" RETENTION_DAYS=30 /opt/anket/deploy/backup/backup-db.sh >> /var/log/anket-backup.log 2>&1
```

Geri yükleme provası (ayda bir):

```bash
ADMIN_DATABASE_URL="postgres://postgres:<sifre>@127.0.0.1:5432/postgres" \
  /opt/anket/deploy/backup/restore-test.sh /var/backups/anket/anket_YYYY-MM-DD_023000.dump
```

## Windows (PowerShell + Görev Zamanlayıcı) Eşdeğeri

```powershell
$stamp = Get-Date -Format "yyyy-MM-dd_HHmmss"
$dir = "D:\Backups\Anket"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$out = Join-Path $dir "anket_$stamp.dump"

# PGPASSWORD veya pgpass.conf ile kimlik doğrulama
pg_dump --format=custom --compress=6 --no-owner --no-acl --file="$out" "$env:DATABASE_URL"
if ($LASTEXITCODE -ne 0) { throw "pg_dump başarısız" }

# 30 günden eski yedekleri temizle
Get-ChildItem $dir -Filter "anket_*.dump" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } | Remove-Item -Force
```

