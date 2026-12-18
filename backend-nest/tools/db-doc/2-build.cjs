// 2. adım: 1-dump.cjs'in ürettiği JSON'dan markdown doküman üretir.
// Şema anlatımları bu dosyada, elle yazılan 6.-8. bölümler tail.md dosyasındadır.
// Kullanım: node tools/db-doc/2-build.cjs <girdi.json> <cikti.md>
const fs = require('fs');
const path = require('path');
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const OUT = process.argv[3];

const SCHEMAS = ['sys', 'org', 'iam', 'people', 'survey', 'dist', 'resp', 'report', 'act', 'audit'];

const SCHEMA_INFO = {
  sys: {
    ozet: 'Kiracı, ayarlar, altyapı',
    uzun: 'Sistemin tabanı. `tenants` kiracı (kurum) kaydı: her tabloda `tenant_id` var, yani sistem baştan çok kiracılı. `settings` anahtar/değer ayarlar (saklama süreleri, en küçük rapor grubu gibi), `features` özellik bayrakları (ör. WhatsApp açık mı). `outbox` kuyruk: worker süreci bunu okuyup SMS/e-posta gönderir, bu yüzden Redis gerekmiyor. `idempotency_keys` aynı isteğin iki kez işlenmesini engeller. `files` yüklenen dosyalar.',
  },
  org: {
    ozet: 'Birim ağacı',
    uzun: 'Kurumun yapısı: yerleşke › bina › departman, ayrıca bölge › bayi. Ağaç `units.path` kolonunda **ltree** tipiyle tutulur; bu sayede "şu birimin altındaki her şey" tek sorguyla bulunur ve yöneticinin görme kapsamı buradan uygulanır. `unit_types` birim türlerini tanımlar (departman, bayi…). `unit_history` taşıma ve yeniden adlandırma geçmişini tutar; eski raporlar bozulmasın diye geçmiş silinmez.',
  },
  iam: {
    ozet: 'Kullanıcı, rol, izin, oturum, 2FA',
    uzun: 'Panele giren yönetici kullanıcılar. Giriş **e-posta + parola** ile olur (portal entegrasyonu `014` ile kaldırıldı). `roles` + `role_permissions` + `permissions` izin paketlerini, `role_assignments` kullanıcıya hangi rolün hangi birim kapsamında verildiğini tutar; `special_grants` tek bir kullanıcıya süreli ek izin verir. `sessions` açık oturumlardır — tarayıcıdaki çerezde yalnız bu satırın `id` değeri durur, JWT kullanılmaz. `user_totp` ve `totp_recovery_codes` iki adımlı doğrulama (TOTP) içindir; hassas (`is_sensitive`) izni olan kullanıcılarda zorunludur.',
  },
  people: {
    ozet: 'Anket alan kişiler, gruplar, Excel aktarma',
    uzun: 'Anketi dolduracak kişiler: çalışan veya müşteri. Telefon **şifreli** saklanır (`phone_enc`); tekrar kontrolü için kör indeks (`phone_bidx`), ekranda göstermek için son 4 hane (`phone_last4`) ayrı tutulur — düz telefon numarası veritabanında hiç yoktur. `unit_assignments` kişinin birim geçmişi, `groups` / `group_members` gönderim listeleri. `import_batches` / `import_rows` Excel içe aktarmadır: önce önizleme, sonra onay.',
  },
  survey: {
    ozet: 'Anket, sürüm, soru, mantık, şablon',
    uzun: 'Anketin içeriği. `surveys` anket başlığı, `versions` sürümleri: bir sürüm yayına çıkınca soruları **değiştirilemez**, değişiklik yeni sürüm açar (tetikleyiciyle korunur). `sections` bölümler, `questions` sorular, `question_options` seçenekler, `matrix_rows` matris soru satırları, `logic_rules` koşullu gösterim kuralları. Editör taslağı tek belge olarak `versions.draft_doc`ta tutar; yayında belge bu tablolara açılır ve `definition` değişmez anlık görüntü olur. `templates` şablonlar (`is_corporate` = herkese açık, değilse yalnız sahibi `created_by` görür), `library_items` soru bankası (kendi + onaylı sorular), `report_tags` rapor etiketleri (sorunun `dimension` değeri), `categories` ve `themes` sınıflama ve görünüm içindir.',
  },
  dist: {
    ozet: 'Gönderim (wave), davet, mesaj',
    uzun: 'Anketin kime, ne zaman gideceği. `waves` bir gönderim turudur (ör. 2026 Q1); gizlilik modu (`named` / `anonymous`) burada seçilir ve **gönderim başladıktan sonra değiştirilemez**. `invitations` kişi başına tek davet (link) tutar. `messages`, `message_events`, `message_templates`, `channel_accounts` SMS / WhatsApp / e-posta gönderimi ve durum takibidir. `suppressions` mesaj gönderilmeyecek adres ve numaralardır.',
  },
  resp: {
    ozet: 'Yanıt toplama',
    uzun: '`responses` bir kişinin bir gönderimdeki yanıt başlığıdır. **`015` ile değişti:** artık iki gizlilik modunda da `person_id` dolu, yani anonim ankette de kimin cevapladığı veritabanında duruyor; kimliği yalnız 🔒 (hassas) izni olan panelde çözebiliyor ve her çözme denetim kaydına yazılıyor. `responses.id` rastgele bir uuid olup **frontend tarafına giden anket bazlı token** olarak kullanılır; kişi kimliği tarayıcıya hiç gitmez. `answers` tek tek cevaplar, `comments` açık uçlu yorumlar, `drafts` yarım kalan doldurmalar.',
  },
  report: {
    ozet: 'Okuma modeli, kayıtlı görünümler, dışa aktarım',
    uzun: 'Rapor ekranları ham yanıt tablolarını taramaz, önceden hesaplanmış toplamları okur: `agg_question` (soru bazlı) ve `agg_participation` (katılım). `saved_views` kayıtlı filtreler, `shares` rapor paylaşımı, `exports` dışa aktarma işleri. `query_log` kimin hangi rapora baktığını tutar ve değiştirilemez.',
  },
  act: {
    ozet: 'Aksiyon takibi',
    uzun: 'Anket sonucuna göre açılan iyileştirme işleri `actions` tablosunda tutulur. `updates` gelişme notlarını, `followers` takipçileri, `share_links` ise cihaz kilitli paylaşım bağlantılarını ve tek kullanımlık OTP durumunu saklar.',
  },
  audit: {
    ozet: 'Denetim kaydı (hash zincirli)',
    uzun: 'Tek tablo: `log`. Yalnız ekleme yapılır; satır **güncellenemez ve silinemez** (tetikleyiciyle korunur). Her satır öncekinin özetini taşır (`prev_hash` → `hash`, hash zinciri); zinciri uygulama yazar, veritabanı da satırların sonradan değişmesini engeller. Böylece araya girip kayıt değiştirmek fark edilir. Giriş denemeleri, kimlik çözme, hassas veri açma ve yetki değişiklikleri buraya yazılır.',
  },
};

const COL_NOTE = {
  'act.share_links.otp_send_pending_until': 'Devam eden OTP gönderiminin son geçerlilik zamanı. Aynı bağlantı için başka bir gönderim bu süre boyunca ayrılmaz.',
  'act.share_links.otp_sent_at': 'OTP e-postası başarıyla gönderildiğinde güncellenir ve yeniden gönderme bekleme süresini başlatır.',
  'dist.event_intake_log.skip_details': 'Satır bazlı atlama nedeni özeti; eski isteklerde boş, ham satır ve iletişim bilgisi tutulmaz (083_event_skip_details.sql).',
  'dist.automation_rules.pause_reason': 'Duraklatma sebebi: manual (kullanıcı) · permission (sahip yetkisiz, sistem) · anonymous (eski K12 kaydı) (088_rule_pause_reason.sql).',
  'dist.automation_rules.paused_by': 'Kuralı duraklatan kullanıcı; boşsa sistem duraklatmıştır.',
  'iam.users.event_archive': 'Kullanıcının Olay Kaynağı ekranındaki kalıcı işlem arşivi (084_event_archive.sql).',
};

const CONTYPE = {
  p: 'Birincil anahtar',
  u: 'Tekil (UNIQUE)',
  c: 'Kural (CHECK)',
  f: 'Yabancı anahtar (FK)',
  x: 'Dışlama (EXCLUDE)',
};

const FUNC_NOTE = {
  no_mutation: 'Denetim kaydında güncelleme ve silmeyi engeller (yalnız ekleme).',
  lock_privacy_mode: 'Gönderim başladıktan sonra anonim / isimli ayarının değiştirilmesini engeller.',
  lock_published: 'Yayındaki anket sürümünün soru / bölüm / mantık kayıtlarının değişmesini engeller.',
  block_reactivate_purged: 'Kalıcı temizlenmiş kaydın yeniden aktifleştirilmesini engeller.',
  purge_person: 'Pasif kişinin kişisel bilgisini boşaltır; satır, bağlı kayıtlar için kalır.',
  purge_user: 'Pasif kullanıcının kimliğini boşaltır, rol atamalarını siler.',
  purge_role: 'Pasif rolü atamalarıyla birlikte kalıcı siler.',
};

// Enum tiplerinin Türkçe karşılıkları (SQL dosyasında yorum yoksa bunlar kullanılır).
const ENUM_NOTE = {
  'act.action_state': 'Aksiyon durumu: planlandı · sürüyor · engellendi · bitti',
  'act.priority': 'Aksiyon önceliği: düşük · orta · yüksek',
  'dist.channel': 'Mesaj kanalı: SMS · WhatsApp · E-posta',
  'dist.delivery_state': 'Mesaj durumu: kuyrukta · gönderildi · ulaştı · okundu · başarısız',
  'dist.progress_state': 'Davetin ilerlemesi: hiç · açıldı · başladı · tamamlandı · süresi geçti',
  'dist.wave_state': 'Gönderim durumu: taslak · planlandı · gönderiliyor · tamamlandı · durduruldu',
  'people.person_type': 'Kişi türü (eski; yerini çoklu kişi rolleri aldı)',
  'survey.privacy_mode': 'Gizlilik modu: anonim · isimli (yalnız bu iki mod var)',
  'survey.question_type': 'Soru türü (17 tip): tek seçim · çok seçim · 5\'li ölçek · NPS · yıldız · evet/hayır · kısa metin · uzun metin · sayı · tarih · açılır liste · matris · semantik fark · sıralama · çoklu metin · tekrarlı liste · fotoğraf',
  'survey.survey_state': 'Anket durumu: taslak · planlandı · yayında · kapandı · arşivlendi',
  'survey.version_state': 'Sürüm durumu: taslak · yayınlandı · kullanımdan çıktı',
  'sys.record_status': 'Kayıt durumu: aktif · pasif (kayıt silinmez, pasife alınır)',
};

const out = [];
const w = (s = '') => out.push(s);
const esc = (s) => String(s).replace(/\|/g, '\\|');

const colsOf = (sch, tbl) => d.cols.filter((c) => c.sch === sch && c.tbl === tbl);
const consOf = (sch, tbl) => d.cons.filter((c) => c.sch === sch && c.tbl === tbl);
const idxOf = (sch, tbl) => d.idx.filter((c) => c.sch === sch && c.tbl === tbl);
const tabsOf = (sch) => d.tables.filter((t) => t.sch === sch).map((t) => t.nm);

// --- Başlık ---
w('# Anket Sistemi — Veritabanı Dokümantasyonu');
w();
// Tarih ve son göç her üretimde hesaplanır (önceden 6 Kasım / 016 olarak sabit yazılıydı).
const sonGoc = fs.readdirSync(path.join(process.cwd(), 'src', 'db', 'sql')).filter((x) => x.endsWith('.sql')).sort().pop();
w(`**Tarih:** ${new Date().toISOString().slice(0, 10)} · **Kaynak:** veritabanı (PostgreSQL 16), \`${sonGoc}\` dahil bütün göçler uygulandıktan sonraki hâli.`);
w();
w('Bu dokümanın tablo, kolon, kural ve indeks listeleri **veritabanından otomatik çıkarıldı**;');
w('yani burada yazan her şey gerçekten veritabanında var. Elle yazılan kısımlar yalnız şema');
w('anlatımları ve kural özetleridir.');
w();
w('> Daha önceki `Veritabanı İlişkileri.md` şirkete yönelik kısa bir özetti ve bazı yerleri');
w('> artık geçersiz (anonim yanıtın kişiye bağlanmaması). Teknik referans **bu** dokümandır.');
w();
w('## İçindekiler');
w();
w('1. [Genel bakış](#1-genel-bakış)');
w('2. [Okuma kılavuzu](#2-okuma-kılavuzu)');
w('3. [Enum tipleri](#3-enum-tipleri)');
w('4. [Şemalar ve tablolar](#4-şemalar-ve-tablolar)');
w('5. [Fonksiyonlar ve tetikleyiciler](#5-fonksiyonlar-ve-tetikleyiciler)');
w('6. [Veritabanının kendiliğinden engellediği şeyler](#6-veritabanının-kendiliğinden-engellediği-şeyler)');
w(`7. [Şema değişiklikleri (001–${sonGoc ? sonGoc.slice(0, 3) : '089'})](#7-şema-değişiklikleri-ve-teslim-sertleştirmeleri)`);
w('8. [Migration düzeni ve komutlar](#8-migration-düzeni-ve-komutlar)');
w();

// --- 1. Genel bakış ---
w('## 1. Genel bakış');
w();
w('| Ölçü | Sayı |');
w('| --- | --- |');
w(`| Şema | ${SCHEMAS.length} |`);
w(`| Tablo | ${d.tables.length} |`);
w(`| Kolon | ${d.cols.length} |`);
w(`| Enum tipi | ${d.enums.length} |`);
w(`| Kısıt (PK / UNIQUE / CHECK / FK) | ${d.cons.length} |`);
w(`| İndeks | ${d.idx.length} |`);
w(`| Fonksiyon | ${d.funcs.length} |`);
w(`| Tetikleyici | ${d.trigs.length} |`);
w();
w('### Şemalar');
w();
w('Her şema bir konu alanı. NestJS tarafındaki modüller de aynı hatlarda bölünüyor (modüler monolit).');
w();
w('| Şema | Ne tutar | Tablo |');
w('| --- | --- | --- |');
SCHEMAS.forEach((s) => w(`| \`${s}\` | ${SCHEMA_INFO[s].ozet} | ${tabsOf(s).length} |`));
w();
w('### Veri akışı — bir anket baştan sona');
w();
w('```');
w('org.units          kurumun birim ağacı kurulur');
w('   ↓');
w('people.persons     kişiler birimlere bağlanır (Excel ile veya elle)');
w('   ↓');
w('people.groups      gönderim listesi oluşturulur');
w('   ↓');
w('survey.surveys → survey.versions → survey.questions     anket yazılır ve yayınlanır');
w('   ↓');
w('dist.waves         gönderim turu açılır (gizlilik modu burada seçilir)');
w('   ↓');
w('dist.invitations   kişi başına tek davet · dist.messages SMS/e-posta');
w('   ↓');
w('resp.responses → resp.answers     kişi doldurur (token = responses.id)');
w('   ↓');
w('report.agg_question / agg_participation     toplamlar hesaplanır');
w('   ↓');
w('act.actions        sonuca göre iyileştirme işi açılır');
w('```');
w();
w('### Her tabloda tekrar eden ortak kolonlar');
w();
w('- **`tenant_id`** — kiracı (kurum). Sistem çok kiracılı; her sorgu bu kolonla sınırlanır.');
w('- **`status`** (`sys.record_status`: `active` / `passive`) — kayıt silinmez, pasife alınır.');
w('- **`deactivated_at`** — pasife alınma tarihi; saklama süresi bu tarihten hesaplanır.');
w('  Kural: `status = passive` ⇔ `deactivated_at` dolu (CHECK ile zorlanır).');
w('- **`purged_at`** — kalıcı temizlendi: kişisel bilgi boşaltıldı, satır bağlı kayıtlar için kaldı.');
w('- **`created_at` / `updated_at`** — kayıt zamanları.');
w();

// --- 2. Okuma kılavuzu ---
w('## 2. Okuma kılavuzu');
w();
w('Aşağıdaki kolon tablolarında:');
w();
w('| Sütun | Anlamı |');
w('| --- | --- |');
w('| **Kolon** | Kolon adı. `🔑` birincil anahtar, `🔗` başka tabloya bağ (FK). |');
w('| **Tip** | PostgreSQL veri tipi. |');
w('| **Zorunlu** | `✓` = NOT NULL (boş bırakılamaz). |');
w('| **Varsayılan** | Değer verilmezse ne yazılır. |');
w('| **Açıklama** | SQL dosyasındaki Türkçe yorum ve bağlı olduğu tablo. |');
w();
w('Sık geçen tipler: `bigint` sayısal kimlik · `uuid` rastgele kimlik (sıra sızdırmaz) ·');
w('`timestamptz` saat dilimli zaman · `date` yalnız gün · `jsonb` serbest yapı ·');
w('`ltree` ağaç yolu (birim hiyerarşisi) · `bytea` ikili veri (şifreli alanlar) ·');
w('`inet` IP adresi · `citext` büyük/küçük harf duyarsız metin.');
w();

// --- 3. Enumlar ---
w('## 3. Enum tipleri');
w();
w('Sabit değer listeleri. Veritabanı bu listelerin dışında bir değere izin vermez.');
w();
w('| Tip | Değerler | Açıklama |');
w('| --- | --- | --- |');
d.enums.forEach((e) => {
  const key = `${e.sch}.${e.nm}`;
  w(`| \`${key}\` | ${e.vals.split(', ').map((v) => '`' + v + '`').join(' · ')} | ${esc(d.enumNote[key] || ENUM_NOTE[key] || '')} |`);
});
w();

// --- 4. Şemalar ---
w('## 4. Şemalar ve tablolar');
w();
SCHEMAS.forEach((sch, si) => {
  w(`### 4.${si + 1} \`${sch}\` — ${SCHEMA_INFO[sch].ozet}`);
  w();
  w(SCHEMA_INFO[sch].uzun);
  w();
  tabsOf(sch).forEach((tbl) => {
    const key = `${sch}.${tbl}`;
    const note = d.tableNote[key];
    w(`#### \`${key}\``);
    w();
    if (note) {
      w(`*${note}*`);
      w();
    }

    const cs = consOf(sch, tbl);
    const pk = cs.find((c) => c.typ === 'p');
    const pkCols = pk ? (pk.def.match(/\((.*)\)/) || [, ''])[1].split(',').map((x) => x.trim()) : [];
    const fks = {};
    cs.filter((c) => c.typ === 'f').forEach((c) => {
      const m = c.def.match(/FOREIGN KEY \((.*?)\) REFERENCES (.*?)\(/);
      if (m) {
        m[1].split(',').forEach((col) => {
          fks[col.trim()] = m[2].trim();
        });
      }
    });

    w('| Kolon | Tip | Zorunlu | Varsayılan | Açıklama |');
    w('| --- | --- | --- | --- | --- |');
    colsOf(sch, tbl).forEach((c) => {
      const mark = (pkCols.includes(c.nm) ? '🔑 ' : '') + (fks[c.nm] ? '🔗 ' : '');
      let dflt = c.dflt || '';
      if (/nextval|GENERATED/.test(dflt)) dflt = 'otomatik';
      dflt = dflt.replace(/::[a-z_. ]+/g, '').replace(/^'(.*)'$/, '$1');
      const kisaTip = c.typ
        .replace('timestamp with time zone', 'timestamptz')
        .replace('timestamp without time zone', 'timestamp')
        .replace('character varying', 'varchar')
        .replace('double precision', 'float8');
      const kolonAnahtari = `${key}.${c.nm}`;
      let aciklama = d.colNote[kolonAnahtari] || COL_NOTE[kolonAnahtari] || '';
      if (fks[c.nm]) aciklama = (aciklama ? aciklama + ' ' : '') + `→ \`${fks[c.nm]}\``;
      w(`| ${mark}\`${c.nm}\` | \`${kisaTip}\` | ${c.nullable === 'NO' ? '✓' : ''} | ${esc(dflt)} | ${esc(aciklama)} |`);
    });
    w();

    const rules = cs.filter((c) => c.typ === 'c' || c.typ === 'u' || c.typ === 'x');
    if (rules.length) {
      w('**Kurallar:**');
      w();
      rules.forEach((c) => w(`- *${CONTYPE[c.typ]}* \`${c.nm}\` — \`${c.def}\``));
      w();
    }
    const ix = idxOf(sch, tbl).filter((i) => !/_pkey$/.test(i.nm));
    if (ix.length) {
      w('**İndeksler:**');
      w();
      ix.forEach((i) => w(`- \`${i.nm}\` — \`${i.def.replace(/^CREATE (UNIQUE )?INDEX \S+ ON \S+ USING /, '')}\``));
      w();
    }
  });
});

// --- 5. Fonksiyon / tetikleyici ---
w('## 5. Fonksiyonlar ve tetikleyiciler');
w();
w('İş kurallarının bir kısmı uygulamada değil, veritabanında duruyor. Nedeni basit: yazılımda bir');
w('yer unutulsa bile kural yine de işler.');
w();
w('### Fonksiyonlar');
w();
w('| Fonksiyon | Parametre | Döner | Ne yapar |');
w('| --- | --- | --- | --- |');
d.funcs.forEach((f) => {
  w(`| \`${f.sch}.${f.nm}\` | ${esc(f.args || '—')} | \`${f.ret}\` | ${FUNC_NOTE[f.nm] || ''} |`);
});
w();
w('### Tetikleyiciler');
w();
w('| Tetikleyici | Tablo | Ne zaman |');
w('| --- | --- | --- |');
d.trigs.forEach((t) => {
  const m = t.def.match(/(BEFORE|AFTER|INSTEAD OF) ([A-Z ]+?) ON /);
  const ne = m ? m[2].trim().toLowerCase().replace(/insert/g, 'ekleme').replace(/update/g, 'güncelleme').replace(/delete/g, 'silme').replace(/ or /g, ' / ') : '';
  const zaman = m ? (m[1] === 'BEFORE' ? 'öncesi' : 'sonrası') : '';
  w(`| \`${t.nm}\` | \`${t.sch}.${t.tbl}\` | ${ne} ${zaman} |`);
});
w();

// Elle yazılan son bölümler (kural özeti, Faz 1 değişiklikleri, komutlar).
const tail = fs.readFileSync(path.join(__dirname, 'tail.md'), 'utf8');
fs.writeFileSync(OUT, out.join('\n') + '\n' + tail);
console.log('yazildi:', OUT, '|', out.length, 'satir');
