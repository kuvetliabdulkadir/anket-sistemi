// Denetim günlüğüne yazılabilen eylem kodlarının tek listesi.
//
// Neden ayrı dosya ve neden tip: panel her kodu Türkçeleştiriyor
// (frontend/packages/i18n/src/tr/admin.json → audit.action.<kod>). Kod eklenip
// çevirisi unutulunca ekranda ham kod görünüyordu — 13 Kasım'da 39 kod toplu
// çevrildi. Liste tip hâline getirilince derleyici yeni kodu burada bildirmeye
// zorlar, `audit-actions.spec.ts` de çevirisi olmayan kodu yakalar.
//
// Not: tip YALNIZ yeni yazımları bağlar. Veritabanında eski/yabancı kod bulunabilir;
// okuma tarafı (audit-log.service) bu yüzden düz string ile çalışmaya devam ediyor.

export const AUDIT_ACTIONS = [
  // --- oturum ve kimlik
  'auth.login',
  'auth.login_failed',
  'auth.logout',
  'auth.password_change_failed',
  'auth.password_changed',
  'auth.password_reset',
  'auth.password_reset_requested',
  'auth.stepup',
  'auth.stepup_failed',
  'auth.totp_disabled',
  'auth.totp_enabled',
  'auth.totp_failed',
  'auth.totp_recovery_regenerated',
  'auth.totp_recovery_used',
  'auth.totp_reset',
  'auth.totp_setup_started',
  'auth.totp_verified',

  // --- yöneticiler ve yetkiler
  'manager.deactivate',
  'manager.inviteCancel',
  'manager.reactivate',
  'manager.surveysTransfer',
  'manager.update',
  'rolePackage.create',
  'rolePackage.duplicate',
  'rolePackage.update',
  'user.activated',
  'user.invited',
  'user.reinvited',

  // --- kişiler, gruplar, birimler
  // Gruplarınki noktasız: modül yazıldığında bu biçim kullanılmıştı, kayıtlar
  // veritabanında durduğu için değiştirilmedi.
  'groupActivated',
  'groupChanged',
  'groupCreated',
  'groupDeactivated',
  'peopleExported',
  'person.bulk',
  'person.bulkDeactivate',
  'person.create',
  'person.deactivate',
  'person.import',
  'person.reactivate',
  'person.unblock',
  'person.unsubscribed',
  'person.update',
  'person.waOptout',
  'personRole.create',
  'personRole.deactivate',
  'personRole.reactivate',
  'personRole.update',
  'phoneRevealed',
  'unit.bulkDeactivate',
  'unit.create',
  'unit.deactivate',
  'unit.import',
  'unit.move',
  'unit.reactivate',
  'unit.update',
  'unit_type.delete',
  'unit_type.save',

  // --- ayarlar ve dışa aktarma
  'audit.export',
  'messageTemplate.clearDefault',
  'messageTemplate.create',
  'messageTemplate.delete',
  'messageTemplate.setDefault',
  'messageTemplate.update',
  'setting.builtinMessage', // yerleşik davet/hatırlatma metni kaydedildi (metin yazılmaz)
  'setting.builtinMessageReset', // yerleşik metin varsayılana döndü
  'setting.email', // Faz 5 / 5.7: SMTP ayarları (parola yazılmaz)
  'setting.emailTest', // deneme e-postası (maskeli adres)
  'setting.eventSignature', // Olay imza anahtarı üretildi ya da kaldırıldı (anahtar yazılmaz)
  'setting.fill', // Doldurma ekranı: varsayılan metinler + logo konumu
  'setting.general',
  'setting.peopleSource', // Kişi kaynağı bağlantısı (anahtar yazılmaz)
  'setting.peopleSourceRun', // Kişi kaynağı elle çalıştırıldı / engellenen çalışma onaylandı
  'setting.retention',
  'retention.purge', // gece temizliği: süresi dolan pasif kişi/kullanıcı kimliksizleştirildi (sayı)
  'setting.sms', // Faz 5 / 5.2: SMS sağlayıcı (gizli değer yazılmaz)
  'setting.smsTest', // test SMS'i (numaranın son 4 hanesi)
  'setting.whatsapp', // Faz 5 / 5.9c: WhatsApp aç/kapa + Meta hesabı (anahtar yazılmaz)
  'setting.whatsappTest', // 5.10b: Meta bağlantı denemesi
  // --- anket (Faz 2)
  'survey.archive',
  'survey.cancelSchedule',
  'survey.close',
  'survey.create',
  'survey.delete',
  'survey.extend',
  'survey.newVersion',
  'survey.publish',
  'survey.remind',
  'survey.unarchive',
  // --- anket kategorileri (Faz 2 / 2.2)
  'surveyCategory.activate',
  'surveyCategory.create',
  'surveyCategory.deactivate',
  'surveyCategory.merge',
  'surveyCategory.update',
  // --- şablonlar (Faz 2 / 2.9)
  'template.create',
  'template.delete',
  'template.makePrivate',
  'template.promote',
  'template.update',
  // --- rapor etiketleri (Faz 2 / 2.10)
  'reportTag.create',
  'reportTag.update',
  // --- raporlar (Faz 4). Ham metin ve kişi bilgisi kayda yazılmaz, yalnız ne açıldığı.
  'report.accessChanged',
  'report.accessDenied',
  'report.exported',
  'report.questionRespondentsOpened',
  'report.rawCommentOpened',
  'report.rawCommentsExported',
  'report.respondentAnswersOpened',
  'report.respondentListOpened',
  'report.respondentTableExported',
  'report.viewed',
  // --- aksiyon takibi (Faz 6): not metni kayda yazılmaz
  'action.create',
  'action.state',
  'action.update',
  // --- otomatik gönderim (Faz 3 / 3.11)
  'automation.create',
  'automation.pause',
  'automation.resume',
  'automation.test',
  'automation.update',
  'event.import',
  'portal.sandbox_close',
  'portal.update',
  'auto_action.update',
  'api_key.create',
  'api_key.revoke',
  'action_rule.create',
  'action_rule.delete',
  'action_rule.update',
  'event_field.create',
  'event_field.delete',
  'event_field.update',
  'event_type.create',
  'event_type.delete',
  'event_type.update',
  // --- müşteri takibi (Faz 4 / 4.11): kişi bilgisi gösterir; not metni kayda yazılmaz
  'followUp.opened',
  'followUp.updated',
  // --- tekrarlayan gönderim (Faz 6 / 6.6)
  'recurrence.create',
  'recurrence.end',
  'recurrence.pause',
  'recurrence.resume',
  'recurrence.update',
  // --- doldurma (katılımcı): anonimde davet ve IP yazılmaz (fill-audit.service)
  'fill.opened',
  'fill.submitted',
  'fill.takeoverDone',
  'fill.takeoverFailed',
  'fill.takeoverRequested',
  // --- sistem (Pano > Sistem kartı)
  'system.retry_failed',
  // --- gönderim (Faz 3)
  'wave.cancel',
  'wave.delete',
  'wave.extend',
  'wave.remind',
  'wave.retry',
  'wave.schedule',
  'wave.start',
  'wave.stop',
  'wave.test',
] as const;

/** Yazılabilir eylem kodu. Yeni kod önce yukarıdaki listeye eklenir. */
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
