## 6. Veritabanının kendiliğinden engellediği şeyler

Bu kuralların hepsi **veritabanında** duruyor. Yani NestJS tarafında bir kontrol yazılmayı
unutsa bile veritabanı yine de izin vermez. Her satırın yanında kuralı uygulayan nesne var.

| Engellenen şey | Nerede |
| --- | --- |
| Yayındaki anketin soruları, bölümleri veya mantık kuralları değiştirilemez; değişiklik yeni sürüm açar | `survey.lock_published` + `questions_lock`, `sections_lock`, `logic_lock` |
| Yayındaki sorunun seçenekleri ve matris satırları da değiştirilemez *(032 ile; önceden açıktı)* | `survey.lock_published_child` + `question_options_lock`, `matrix_rows_lock` |
| Gönderim başladıktan sonra anonim / isimli ayarı değiştirilemez | `dist.lock_privacy_mode` + `waves_lock_privacy` |
| Denetim kaydı güncellenemez ve silinemez | `audit.no_mutation` + `audit_log_immutable` |
| Kalıcı temizlenmiş kişi veya kullanıcı yeniden aktifleştirilemez | `sys.block_reactivate_purged` + `users_no_reactivate`, `persons_no_reactivate` |
| Pasife alınmamış kişi, kullanıcı veya rol temizlenemez | `people.purge_person`, `iam.purge_user`, `iam.purge_role` içindeki kontrol |
| Aynı telefon numarası iki **aktif** kişide olamaz (pasif kişi yeniden eklenebilir) | `persons_phone_uq` (kısmi tekil indeks) |
| Bir yanıtta aynı soru (ve matris satırı / seçenek) iki kez yanıtlanamaz | `answers_once_uq` |
| Boş cevap kaydedilemez: seçenek, sayı, tarih veya yorumdan en az biri dolu olmalı | `answers_check` |
| Bir kişiye bir gönderimde iki davet çıkarılamaz | `invitations_wave_id_person_id_key` |
| **Bir kişi bir gönderimde iki kez yanıt veremez** | `responses_wave_person_uq` *(015 ile eklendi)* |
| **Kişiye bağlı olmayan yanıt kaydedilemez** | `resp.responses.person_id NOT NULL` *(015 ile)* |
| Raporda gösterilecek en küçük grup 5'in altına çekilemez; üst sınır yok, 1000 yalnız teknik tavan *(035 ile; önceden 10)* | `waves_min_group_check` |
| Müşteri olmayan kişiye bayi atanamaz | `persons_check` |
| Pasif kayıt, pasife alınma tarihi olmadan pasif olamaz (ve tersi) | Her tabloda `..._check`: `status = passive` ⇔ `deactivated_at` dolu |
| Temizlenmiş kişide telefon, e-posta ve dış referans kalamaz | `persons_check2` |
| **E-postası veya parolası olmayan kullanıcı oluşturulamaz** | `users_login_required_chk` *(014 ile)* |
| Aynı kiracıda aynı e-posta iki kullanıcıda olamaz (büyük/küçük harf farkı sayılmaz) | `users_tenant_email_uq` |

### Veritabanının engellemediği, uygulamada tutulan kurallar

Bunlar NestJS tarafında yazılır; veritabanı tek başına engelleyemez:

- **Kapsam (hangi yönetici neyi görür):** `iam.role_assignments.unit_path` ile sorgularda
  uygulanır (`unit_path <@ ANY(...)`). Veritabanı kapsamı kendiliğinden daraltmaz.
- **İzin kontrolü:** `permission.guard` içinde. Hassas (`is_sensitive`) izinlerde TOTP zorunluluğu
  da burada.
- **Telefon şifreleme ve kör indeks üretimi:** uygulama anahtarıyla uygulama katmanında.
- **Denetim kaydı hash zinciri:** satırı yazan uygulama `prev_hash` ve `hash` değerlerini hesaplar.
- **Anonim ankette kimlik gizliliği:** veritabanında bağlantı **var**; gizleme kuralı panelde
  (izin + step-up doğrulama + denetim kaydı) uygulanır.

---

## 7. Şema değişiklikleri ve teslim sertleştirmeleri

Şemanın ilk hâli `001`–`013` dosyalarında duruyor ve **değiştirilmiyor**. 2026-11-05/06
tarihlerinde alınan kararların şemaya yansıması üç ayrı dosyayla yapıldı:

### `014_remove_portal.sql` — portal kaldırıldı

Karar: sistem portalın içine gömülmüyor, ayrı çalışıyor ve kendi giriş paneli var.

| İşlem | Ayrıntı |
| --- | --- |
| Düşen kolon | `iam.users.portal_sub` |
| Düşen kısıtlar | `users_tenant_id_portal_sub_key` (UNIQUE), `users_check2`, `users_check3` |
| Eklenen kısıtlar | `users_login_required_chk` (e-posta **ve** parola zorunlu), `users_purged_chk` |
| Yeniden yazılan | `iam.purge_user` (artık `portal_sub` satırı yok) |

### `015_named_link_in_anonymous.sql` — anonim ankette kişi bağlantısı

Karar: anonim ankette de kişi ↔ soru ↔ cevap bağlantısı tutulur; kimliği yalnız 🔒 izinli çözer
ve her çözme denetim kaydına yazılır. Frontend'e kişi kimliği gitmez, `resp.responses.id`
(rastgele uuid) anket bazlı token olarak kullanılır.

| İşlem | Ayrıntı |
| --- | --- |
| Düşen kısıtlar | `responses_check` (`named` ⇔ kişi dolu), `responses_check1` (anonimde saat yok) |
| Değişen kolon | `resp.responses.person_id` → **NOT NULL** |
| Eklenen kısıt | `responses_wave_person_uq` — UNIQUE (`wave_id`, `person_id`) |
| Düşen tetikleyici | `invitations_anon_guard` ve `dist.guard_anon_invitation()` |
| Dokunulmayan | `dist.lock_privacy_mode`, `waves_min_group_check` |

> **Neden tek kolon yeterli:** `responses.id` rastgele uuid olduğu için sıra veya zaman
> sızdırmaz; `(wave_id, person_id)` tekil olduğu için her kişinin her gönderimde tek ve
> değişmez bir token'ı olur. Ayrı bir "hash tablosu" tutulmasına gerek kalmadı.

### `016_auth_tables.sql` — oturum ve 2FA

| Yeni tablo | Ne tutar |
| --- | --- |
| `iam.sessions` | Açık oturumlar. Çerezde yalnız `id` durur; JWT yok. `stepup_at` hassas işlem öncesi kod doğrulaması. |
| `iam.user_totp` | TOTP kurulumu. `secret_enc` şifreli; `last_step` aynı kodun ikinci kez kullanılmasını engeller. |
| `iam.totp_recovery_codes` | Telefon kaybında kullanılan 8 tek kullanımlık kod (yalnız özetleri saklanır). |

### `017`–`031` — Kurum, rehber ve ayarlar

Birimler, kişiler, gruplar, Excel aktarma, yöneticiler, ayarlar ve çoklu kişi rolü için yapılan
değişiklikler. Her dosyanın başında kararı ve gerekçesi Türkçe yazılı; tabloların son hâli
yukarıdaki 4. bölümde.

### `032`–`037` — Anket oluşturucu

| Dosya | Ne değişti | Neden |
| --- | --- | --- |
| `032_survey_builder.sql` | Soru tipi enum'una `star`, `ranking`, `repeat_list`, `number`; seçenek ve matris satırı kilidi; kategoride renk ve aktiflik; ankette `deleted_at` (yumuşak silme); şablonda `is_corporate` | Arayüz 16 tip çiziyordu, enum'da 12 vardı. Yayındaki sorunun seçenekleri değiştirilebiliyordu (açık). |
| `033_survey_categories.sql` | Kategoride `created_by`; ad tekilliği yalnız **aktif** kategoriler arasında (`categories_active_name_uq`) | Pasife alınan kategorinin adı sonsuza dek kilitleniyordu. |
| `034_survey_drafts.sql` | `survey.versions.updated_at` | Editörün "son kayıt" saati ve Anketlerim'in sıralaması. |
| `035_threshold_range.sql` | `waves_min_group_check` → 5–1000 | Karar 18 Kasım: en az 5, üst sınırı anketi hazırlayan seçer. |
| `036_survey_templates.sql` | `survey.templates.updated_at` + liste indeksi | Şablon bilgisi sonradan değişebiliyor. `is_corporate` = **herkese açık** (19 Kasım kararı: sahibi açar/gizler); açıklama `purpose` sütununda. |
| `037_report_tags.sql` | Yeni tablo `survey.report_tags`; soru bankası liste indeksi | Ayarlar → Rapor etiketleri. Soruda ad olarak tutulur (`questions.dimension`); yayındaki soru kilitli olduğu için etiketin adı değişince eski soruların boyutu **değişmez**. |

### `038`–`042` — Gönderim, doldurma ve otomasyon

| Dosya | Ne değişti | Neden |
| --- | --- | --- |
| `038_wave_draft_state.sql` | `dist.waves` taslak durumu ve sihirbaz veri alanı | Yarıda bırakılan gönderim taslak olarak kaydedilsin. |
| `039_dispatch.sql` | Gönderim kitle tanımı, hatırlatma ve mesaj kuyruğu alanları | Sihirbaz, planlama, hatırlatma ve SMS kuyruğu. |
| `040_fill_sessions.sql` | Doldurma oturum çerezi özeti, tek cihaz kirası ve SMS devralma OTP tablosu | Linkin cihaza bağlanması ve SMS koduyla güvenli devralma. |
| `041_automations.sql` | Otomatik gönderim kuralları ve tetikleyici olay alanları | Olay bazlı otomatik anket gönderimi. |
| `042_event_history.sql` | Olay içe aktarma geçmişi | Excel ile gelen olayların izlenmesi ve tekrar engeli. |

### `043`–`044` — Raporlar ve müşteri takip listesi

| Dosya | Ne değişti | Neden |
| --- | --- | --- |
| `043_report_release.sql` | Anonim cevaplarda parti açma (eşik + adım) alanları | Kimlik çıkarımını önlemek için sonuçlar tek tek değil partiyle görünür olur. |
| `044_follow_ups.sql` | Müşteri takip listesi tablosu | "İletişime geçelim mi?" → Evet yanıtlarının takibi. |

### `045`–`047` — Gerçek SMS, e-posta ve WhatsApp

| Dosya | Ne değişti | Neden |
| --- | --- | --- |
| `045_channel_accounts.sql` | Kurum bazlı şifreli kanal hesapları (SMS / SMTP / WhatsApp) | Sağlayıcı parolaları panelden girilip AES-256-GCM ile saklanır. |
| `046_delivery_report.sql` | Mesaj teslim raporu sorgulama alanları | İleti Merkezi teslim durumlarının zamanlayıcıyla çekilmesi. |
| `047_whatsapp.sql` | Kişide `wa_ok`, şablonlarda `wa_approval` ve WhatsApp gönderim alanları | Meta WhatsApp Cloud API desteği ve yedek kanal geçişi. |

### `048`–`050` — Aksiyonlar, tekrarlayan anketler ve bildirimler

| Dosya | Ne değişti | Neden |
| --- | --- | --- |
| `048_actions.sql` | Aksiyon takibi alanları (puan bağlantısı, iptal sebebi, gecikme hatırlatması) | Rapor bulgularının sorumlulara atanıp kapanışının izlenmesi. |
| `049_recurrences.sql` | Tekrarlayan gönderim tanımları ve dönem kayıtları | Aylık/çeyreklik otomatik yeni gönderim açma ve dönem karşılaştırması. |
| `050_notifications.sql` | `sys.notifications` tablosu ve `dedupe_key` | Panel içi zil bildirimleri (gönderim tamamlandı, sonuçlar hazır, aksiyon). |

### `051`–`058` — Çok kanallı gönderim, sertleştirmeler ve WhatsApp webhook

| Dosya | Ne değişti | Neden |
| --- | --- | --- |
| `051_wave_wizard_state.sql` | Planlı gönderimde de `wizard_state` saklanır | Planlı gönderim iptal → taslak düzenlemede sihirbaz tam dolu açılır. |
| `052_wa_approval_not_found.sql` | `wa_approval` kısıtına `not_found` eklendi | Meta'da bulunamayan şablon "Reddedildi" ile karışmasın. |
| `053_multichannel_email.sql` | Kişide e-posta izni + kör indeks; gönderimde `channel_order` ve `send_mode` | E-posta anket daveti ve SMS/WhatsApp/E-posta sıralı veya eşzamanlı gönderim. |
| `054_drop_channel_policy.sql` | Eski `waves.channel_policy` kolonu kaldırıldı | Yerini `053`'teki `channel_order` + `send_mode` aldı. |
| `055_session_code_stepup.sql` | `iam.sessions.code_stepup_at` kolonu | Ham veri indirmede girişteki 2FA sayılmaz, taze kod penceresi istenir. |
| `056_wa_ok_default_true.sql` | `people.persons.wa_ok` varsayılan `true` | Yeni eklenen kişilerde WhatsApp izni de SMS ve e-posta gibi varsayılan açık. |
| `057_action_due_reminder.sql` | `act.actions.due_reminded_for` kolonu | Son güne 2 gün kala tek hatırlatma e-postası (tarih ertelenirse yeniden). |
| `058_whatsapp_webhook.sql` | Hesapta şifreli Meta App Secret, doğrulama kodu ve son bildirim anı | `/api/webhook/whatsapp` imza doğrulama, iletildi/okundu/gitmedi ve `DUR` işlemesi. |

### `059`–`078` — Olay türleri, otomatik aksiyonlar, portal, dış API, rapor erişimi ve aksiyon paylaşımı

| Dosya | Ne değişti | Neden |
| --- | --- | --- |
| `059`–`061` | `dist.event_types`, `dist.event_fields`, `waves.email_override` | Özel olay türleri/alanları ve gönderim bazlı e-posta metni özelleştirme. |
| `062`–`065`, `067`–`072` | `dist.action_rules`, `action_routes`, `act.portal_connections`, `act.portal_tickets`, `act.trigger_retries` | Düşük puan / toplu rapor otomatik aksiyonları, portal talebi/kapanış durumları ve kalıcı tetikleyici kuyruğu. |
| `066_api_keys.sql` | `sys.api_keys` (SHA-256 özet, kapsamlar, son geçerlilik) | ÇİP/ERP dış sistemleri için yönetici parolasız Bearer API anahtarları. |
| `073`–`074` | Tekrarlayan dönem bildirimleri ve mesajlarda olay alanı desteği | Atlanan/duraklatılan dönemlerde zil + e-posta uyarısı ve dinamik olay yer tutucuları. |
| `075_report_access.sql` | `survey.surveys.report_access` ve `survey.report_viewers` | Anket bazında standart / kısıtlı rapor izleyici erişimi. |
| `076_integration_sources.sql` | `sys.integration_sources` ve `dist.event_intake_log` | ÇİP kişi/birim senkronu, olay kaynağı HMAC doğrulaması ve son 20 istek günlüğü. |
| `077`–`078` | `act.share_links` ve atomik OTP gönderim kilidi (`otp_send_pending_until`) | Girişsiz, cihaz-kilitli aksiyon paylaşım bağlantısı ve eşzamanlı OTP koruması. |

### `079`–`093` — Fotoğraf/belge sorusu, PostgreSQL RLS, dış birim API, işlem keşfi/arşivi, otomasyon korumaları ve rapor etiketi anahtarı

| Dosya | Ne değişti | Neden |
| --- | --- | --- |
| `079_photo.sql` | `survey.question_type` + `'photo'`, `resp.photos` tablosu, `resp.answers.photo_count` | 17. soru tipi: EXIF temizlenmiş WebP fotoğraf + önizleme yükleme ve rapor galerisi. |
| `080`–`081` | 83 kurum tablosunda PostgreSQL Row-Level Security (RLS) politikaları | Uygulama rolü (`anket_api`, `NOBYPASSRLS`) için veritabanı düzeyinde kurum izolasyonu. |
| `082_external_units_scope.sql` | API anahtarlarına `units:write` kapsamı eklendi | `POST /api/external/units` ile şirket sisteminden birim/bayi ağacı aktarımı. |
| `083_event_skip_details.sql` | `dist.event_intake_log.skip_details jsonb` kolonu | Dış olay isteklerinde ham veri saklamadan satır/kanal bazlı atlama nedeni özeti. |
| `084_event_archive.sql` | `iam.users.event_archive jsonb NOT NULL DEFAULT '{}'` | Olay Kaynağı ekranında kullanıcı bazlı kalıcı işlem arşivi. |
| `085_rule_anonymous_survey.sql` | `skip_reason` + `'anonymous_survey'`, `notifications.kind` + `'rule_paused'` | Otomatik gönderimi anonim ankete kapatır; mevcut anonim kuralları duraklatıp zil düşürür (088 ile kaldırıldı). |
| `086_answers_once_comment.sql` | `resp.answers_once_uq` indeksine `COALESCE(comment_id, 0)` eklendi | `repeat_list` ve `multi_text` sorularının tek yanıtta birden çok yorum satırı yazabilmesi. |
| `087_reopen_rule_surveys.sql` | Etkin kuralı olan kapanmış anketlerin `live` durumuna açılması | Tek kişilik otomatik gönderim sonrası zamanlayıcının aktif kurallı anketi kapatma düzeltmesi. |
| `088_rule_pause_reason.sql` | `dist.automation_rules.pause_reason`, `paused_by`, `paused_at` + eski duraklatmaların geriye dönük doldurulması | Kural neden, kim tarafından, ne zaman duraklatıldı ekranda görünür; anonim ankete otomatik gönderim açıldı. |
| `089_intake_status.sql` | `event_intake_log.status` + `skipped`, `unauthorized`; eski tümü atlanan istekler `skipped` | Tamamı tekrar olan istek hata sayılmaz; iptal edilmiş anahtarla gelen olay isteği panelde görünür. |
| `090_report_tag_key.sql` | `survey.report_tags.name_key` üretilmiş kolon + `report_tags_name_key_uq` | Rapor etiketlerinde Türkçe karakter ve büyük/küçük harf farkı aynı sayılır (`Bağımlılık` = `bagimlilik`). |
| `091_photo_count_limit.sql` | `resp.answers.answers_photo_count_check` → `1..10` | Soru başına fotoğraf sınırı Ayarlar → Genel üzerinden 1–10 arası yapılandırılabilir. |
| `092_photo_documents.sql` | `resp.photos` + `kind` (`photo`/`document`), `name`, `mime` + kısıtlar | Fotoğraf sorusuna PDF, Word (DOCX), Excel (XLSX) ve CSV belge yükleme desteği (RLS ve kota ortak). |
| `093_photo_doc_count_limit.sql` | `resp.answers.answers_photo_count_check` → `1..20` | Fotoğraf (1–10) ve belge (1–10) sınırları ayrıldı; tek cevapta toplam en çok 20 dosya saklanabilir. |
| `090_report_tag_key.sql` | `report_tags.name_key` (üretilen: Türkçe karakter sadeleşmiş küçük harf); tekil indeks `(tenant_id, name_key)`, eski `lower(name)` indeksi kalkar; çakışan etiket varsa göç durur | "Bağımlılık", "bagimlilik" ve "BAĞIMLILIK" aynı etikettir; düzenleyicide yazılan aynı sayılan ad var olan etikete bağlanır. |

---

## 8. Migration düzeni ve komutlar

### Düzen

- SQL dosyaları: `backend-nest/src/db/sql/NNN_ad.sql`, ada göre sırayla uygulanır.
- Uygulanmışlar `public.schema_migrations (filename, applied_at)` tablosunda tutulur,
  bu yüzden komut tekrar çalıştırılabilir; uygulanmış dosya ikinci kez çalışmaz.
- Her dosya **kendi transaction'ında** çalışır: hata olursa o dosya tamamen geri alınır.
- **Uygulanmış bir dosya değiştirilmez.** Düzeltme de değişiklik de yeni numaralı dosyayla yapılır.
  Nedeni: dosya zaten uygulanmış sayıldığı için düzeltilse bile kimsenin veritabanına geçmez.

### Komutlar

| Komut | Ne yapar |
| --- | --- |
| `npm run db:migrate` | Uygulanmamış SQL dosyalarını sırayla uygular. |
| `npm run db:types` | Veritabanından TypeScript tiplerini üretir → `src/db/types.generated.ts`. |
| `npm run db:reset` | Veritabanını sıfırdan kurar. **Yalnız localhost'ta çalışır** (kilit var). |

Şema değişikliğinden sonra `db:migrate` ve ardından `db:types` çalıştırılır; ikincisi atlanırsa
kod yeni tabloları görmez.

### Yeni bir şema değişikliği yazma sırası

1. Yeni dosya: `src/db/sql/0NN_kisa_ad.sql`, dosya başına Türkçe açıklama ve kararın gerekçesi.
2. Gerçek kısıt adlarını veritabanından oku (`pg_constraint`) — PostgreSQL'in otomatik verdiği
   adlar (`users_check2` gibi) tahmin edilmez.
3. Uygulamadan önce dene: `BEGIN;` → dosya → `ROLLBACK;`. Hata varsa veritabanı etkilenmez.
4. `npm run db:migrate`, sonra `npm run db:types`.
5. Bu dokümanı yeniden üret (aşağıya bak).

### Bu doküman nasıl güncellenir

Tablo / kolon / kural listeleri canlı veritabanından üretildi. Şema değiştiğinde elle
düzeltilmez, yeniden üretilir: `backend-nest` klasöründe `npm run docs:db` (`.env`'deki
veritabanını okur, salt okuma). Elle yazılan kısımlar: şema anlatımları
`tools/db-doc/2-build.cjs` içinde, 6.–8. bölümler `tools/db-doc/tail.md` dosyasında.
