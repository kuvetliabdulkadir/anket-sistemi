// Otomatik gönderim kuralları — yönetim (Faz 3 / 3.11b). Sözleşme: automations.ts
// (meta, list, get, create, update, pause, resume, duplicate, estimate).
//
// Hatalar: 404 RULE_NOT_FOUND (yok ya da kişinin değil), 409 RULE_STATE (geçiş uygun değil),
// 422 VALIDATION (ilk hatalı alan: ad → … → anket yayında değil → metinde {link} yok).
// Otomatik gönderim HER ZAMAN isimlidir (K15-a).
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { scopeCovers } from '../../auth/lib/scope.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { WavesRepository } from '../../dispatch/repositories/waves.repository.js';
import { MailService } from '../../mail/services/mail.service.js';
import { MessageFieldsRepository } from '../../messaging/repositories/message-fields.repository.js';
import { WhatsappSwitchService } from '../../messaging/services/whatsapp-switch.service.js';
import {
  cakisiyor,
  KITLELER,
  kuralHatasi,
  kuralNormalle,
  SINIRLAR,
  varsayilanKural,
  type RuleConfig,
} from '../lib/rule-rules.js';
import {
  AutomationsRepository,
  type KuralSatiri,
} from '../repositories/automations.repository.js';
import { EventTypesService } from './event-types.service.js';

export const ruleErrors = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'RULE_NOT_FOUND'),
  state: () => new ApiError(HttpStatus.CONFLICT, 'RULE_STATE'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
  // Otomatik gönderim isimlidir: isimli gönderim izni olmayan etkinleştiremez
  named: () => new ApiError(HttpStatus.FORBIDDEN, 'NAMED_NOT_ALLOWED'),
  // Kanal izni (channel.sms / channel.whatsapp / channel.email) yok
  channel: () => new ApiError(HttpStatus.FORBIDDEN, 'CHANNEL_NOT_ALLOWED'),
};

@Injectable()
export class AutomationsService {
  constructor(
    private readonly repo: AutomationsRepository,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
    private readonly types: EventTypesService,
    // Kanal denetimi planlı gönderimle aynı kaynaklardan (sihirbaz: WizardService.hazirla)
    private readonly dalgalar: WavesRepository,
    private readonly waAnahtar: WhatsappSwitchService,
    private readonly posta: MailService,
    private readonly alanlar: MessageFieldsRepository,
  ) {}

  async meta(user: SessionUser) {
    const y = await this.perms.forUser(user.userId, user.isSuperAdmin);
    return {
      events: await this.types.catalog(user.tenantId),
      audiences: KITLELER,
      // ERP/CRM bağlantısı ertelendi: olaylar Ayarlar → Olay içe aktarma (Excel) ile gelir
      eventSourceConnected: false,
      canFollowUp:
        user.isSuperAdmin || y.permissions.includes('customer.followup'),
      defaults: varsayilanKural(),
      limits: SINIRLAR,
    };
  }

  private ozet(k: KuralSatiri, adlar: ReadonlyMap<string, string>) {
    return {
      id: k.id,
      name: k.name,
      surveyId: k.survey_id,
      surveyTitle: k.survey_title ?? '',
      eventLabel: adlar.get(k.event_type) ?? k.event_type,
      scopeLabel: k.scope_names.length
        ? k.scope_names.join(', ')
        : 'Tüm kapsam',
      status: k.status,
      last7: { events: k.events7, sent: k.sent7, skipped: k.skipped7 },
      // Anonimde yanıt oranı kural ekranında verilmez (tek kişilik gönderimlerden kim yanıtladı çıkar);
      // yanıtlar raporda eşik ve partilerle görünür.
      rate:
        !k.anonim && k.sent7 > 0
          ? Math.round((k.completed7 / k.sent7) * 100)
          : null,
      privacy: k.anonim ? ('anonymous' as const) : ('named' as const),
      pause:
        k.status === 'paused'
          ? {
              reason: k.pause_reason,
              by: k.paused_by_name,
              at: k.paused_at ? new Date(k.paused_at).toISOString() : null,
            }
          : null,
    };
  }

  async list(user: SessionUser) {
    const adlar = await this.types.labels(user.tenantId);
    return (await this.repo.list(user.tenantId, user.userId)).map((k) =>
      this.ozet(k, adlar),
    );
  }

  async bul(user: SessionUser, id: string): Promise<KuralSatiri> {
    const k = await this.repo.one(user.tenantId, user.userId, id);
    if (!k) throw ruleErrors.notFound();
    return k;
  }

  async detail(user: SessionUser, id: string) {
    const k = await this.bul(user, id);
    const kardesler = await this.repo.siblings(user.tenantId, user.userId);
    const adlar = await this.types.labels(user.tenantId);
    return {
      ...this.ozet(k, adlar),
      config: k.config,
      conflict: cakisiyor(
        {
          id: k.id,
          status: k.status,
          eventType: k.event_type,
          units: k.config.units ?? [],
        },
        kardesler,
      ),
    };
  }

  /**
   * Kanal izni: yetkisiz kanal eklenemez; etkinleştirmede (yeni etkin kural, taslak/duraklatılmış
   * kuralı açma) kuraldaki her kanal izinli olmalı. Mevcut kuraldaki yetkisiz kanal kaldırılabilir,
   * kanalı değiştirmeyen düzenleme ve durdurma serbest; çalışan kural kendiliğinden durdurulmaz.
   */
  private async kanalIzni(
    user: SessionUser,
    c: RuleConfig,
    onceki: readonly string[],
    etkinlestirme: boolean,
  ): Promise<void> {
    if (user.isSuperAdmin) return;
    const y = await this.perms.forUser(user.userId, false);
    const kanallar: readonly string[] = Array.isArray(c.channels) ? c.channels : [];
    const yasak = kanallar.filter(
      (k) =>
        !y.permissions.includes(`channel.${k}`) &&
        (etkinlestirme || !onceki.includes(k)),
    );
    if (yasak.length) throw ruleErrors.channel();
  }

  /**
   * Kurum izolasyonu + yetki kapsamı (taslak dahil her yazmada, sürdürmede ve kopyada): anket ve birimlerin
   * HEPSİ bu kurumda. Tek yabancı/olmayan kimlik → 422, hiçbir şey yazılmaz.
   */
  private async kurumDenetle(user: SessionUser, c: RuleConfig): Promise<void> {
    if (c.surveyId && !(await this.repo.surveyInTenant(user.tenantId, c.surveyId)))
      throw ruleErrors.validation({ surveyId: 'invalid' });
    const yollar = await this.repo.unitPathsInTenant(user.tenantId, c.units);
    if (!yollar) throw ruleErrors.validation({ units: 'invalid' });
    // Yetki kapsamı (merkezi hesap): her birim kişinin kapsamında olmalı; tek kapsam dışı → hepsi
    // reddedilir. Boş liste "kapsamımın tamamı" demektir; çalışma anında kişi kapsamla süzülür.
    if (!user.isSuperAdmin && yollar.length) {
      const { scope } = await this.perms.forUser(user.userId, false);
      if (yollar.some((p) => !scopeCovers(scope, p))) throw ruleErrors.validation({ units: 'scope' });
    }
  }

  /** Biçim + (etkinleştirmede) anket yayında ve metinde {link}. */
  private async denetle(
    user: SessionUser,
    c: RuleConfig,
    etkin: boolean,
  ): Promise<void> {
    // Gövde derin doğrulanmıyor: tipi bozuk alan 500'e düşmesin, alan hatası olsun
    if (typeof c.name !== 'string')
      throw ruleErrors.validation({ name: 'required' });
    if (!Array.isArray(c.units) || c.units.some((u) => typeof u !== 'string'))
      throw ruleErrors.validation({ units: 'invalid' });
    if (typeof c.smsText !== 'string')
      throw ruleErrors.validation({ smsText: 'link' });
    if (
      !c.delay ||
      typeof c.delay !== 'object' ||
      !c.reminder ||
      typeof c.reminder !== 'object'
    ) {
      throw ruleErrors.validation({ delay: 'range' });
    }
    const ad =
      !c.name.trim() || c.name.trim().length > 80 ? { name: 'required' } : null;
    if (ad) throw ruleErrors.validation(ad);
    await this.kurumDenetle(user, c);
    // Anonim ankete otomatik gönderim serbest (gönderim anonim açılır); etkinleştirmek için isimli
    // ankette isimli gönderim izni, anonimde gönderim izni gerekir (elle gönderimle aynı).
    if (etkin && !user.isSuperAdmin) {
      const anonim =
        !!c.surveyId &&
        (await this.repo.surveyAnonymous(user.tenantId, c.surveyId));
      const y = await this.perms.forUser(user.userId, false);
      if (!y.permissions.includes(anonim ? 'dispatch.send' : 'dispatch.named'))
        throw ruleErrors.named();
    }
    if (
      etkin &&
      (!c.surveyId ||
        !(await this.repo.surveyPublished(
          user.tenantId,
          user.userId,
          c.surveyId,
        )))
    ) {
      throw ruleErrors.validation({ surveyId: 'published' });
    }
    // Kanal şablonları: kullanıcının görebildiği, onaylı WhatsApp / etkin e-posta davet şablonları
    const kanallar = Array.isArray(c.channels) ? c.channels : [];
    const wa = kanallar.includes('whatsapp');
    const em = kanallar.includes('email');
    const waSablonlar = wa
      ? await this.dalgalar.channelTemplates(
          user.tenantId,
          user.userId,
          'whatsapp',
        )
      : [];
    const h = kuralHatasi(
      c,
      etkin,
      await this.types.codes(user.tenantId),
      !etkin || !wa || waSablonlar.length > 0,
      await this.alanlar.kodlar(user.tenantId),
    );
    if (h) throw ruleErrors.validation(h);
    if (!etkin) return;
    // Kanal gerçekten kapalıysa (Ayarlar'da hazır değil) etkinleştirilemez
    if (wa && !(await this.waAnahtar.kullanilabilir(user.tenantId)))
      throw ruleErrors.validation({ channels: 'whatsapp_disabled' });
    if (em && !(await this.posta.hazirMi(user.tenantId)))
      throw ruleErrors.validation({ channels: 'email_disabled' });
    if (
      wa &&
      c.waTemplateId &&
      !waSablonlar.some((t) => t.id === c.waTemplateId)
    )
      throw ruleErrors.validation({ waTemplateId: 'template' });
    if (
      em &&
      c.emailTemplateId &&
      !(await this.dalgalar.channelTemplateOk(
        user.tenantId,
        user.userId,
        'email',
        c.emailTemplateId,
      ))
    )
      throw ruleErrors.validation({ emailTemplateId: 'template' });
  }

  private kaydet(
    user: SessionUser,
    action:
      | 'automation.create'
      | 'automation.update'
      | 'automation.pause'
      | 'automation.resume',
    id: string,
    meta: Record<string, unknown>,
    ip: string | null,
  ) {
    return this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action,
        subjectType: 'automation',
        subjectId: id,
        meta,
        ip,
      }),
    );
  }

  async create(
    user: SessionUser,
    ham: RuleConfig,
    activate: boolean,
    ip: string | null,
  ): Promise<{ id: string }> {
    const config = kuralNormalle(ham);
    await this.kanalIzni(user, config, [], activate);
    await this.denetle(user, config, activate);
    const id = await this.repo.insert({
      tenantId: user.tenantId,
      ownerId: user.userId,
      config,
      status: activate ? 'active' : 'draft',
    });
    await this.kaydet(
      user,
      'automation.create',
      id,
      { name: config.name.trim(), active: activate },
      ip,
    );
    return { id };
  }

  /** Etkinleştirme istenmediyse durum değişmez (etkin kural etkin kalır — sahte API ile aynı). */
  async update(
    user: SessionUser,
    id: string,
    ham: RuleConfig,
    activate: boolean,
    ip: string | null,
  ): Promise<void> {
    const config = kuralNormalle(ham);
    const k = await this.bul(user, id);
    // Etkin kuralı kaydetmek etkinleştirme sayılmaz (çalışan kural kanal izni yüzünden kilitlenmesin)
    await this.kanalIzni(
      user,
      config,
      kuralNormalle(k.config).channels,
      activate && k.status !== 'active',
    );
    await this.denetle(user, config, activate || k.status === 'active');
    await this.repo.update(id, config, activate ? 'active' : null);
    await this.kaydet(
      user,
      'automation.update',
      id,
      { name: config.name.trim(), active: activate || k.status === 'active' },
      ip,
    );
  }

  async pause(user: SessionUser, id: string, ip: string | null): Promise<void> {
    await this.bul(user, id);
    if (
      !(await this.repo.setStatus(
        user.tenantId,
        user.userId,
        id,
        'active',
        'paused',
      ))
    )
      throw ruleErrors.state();
    await this.kaydet(user, 'automation.pause', id, {}, ip);
  }

  async resume(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<void> {
    const k = await this.bul(user, id);
    // Sürdürmek etkinleştirmektir: kural hâlâ geçerli olmalı (anket yayında, {link} var, kanallar izinli)
    const kanalli = kuralNormalle(k.config);
    await this.kanalIzni(user, kanalli, kanalli.channels, true);
    await this.denetle(user, k.config, true);
    if (
      !(await this.repo.setStatus(
        user.tenantId,
        user.userId,
        id,
        'paused',
        'active',
      ))
    )
      throw ruleErrors.state();
    await this.kaydet(user, 'automation.resume', id, {}, ip);
  }

  /** Kopya taslaktır, olay geçmişi taşınmaz. */
  async duplicate(
    user: SessionUser,
    id: string,
    ip: string | null,
  ): Promise<{ id: string }> {
    const k = await this.bul(user, id);
    // Kopya yeni kuraldır: yetkisiz kanalı taşıyamaz
    await this.kanalIzni(user, kuralNormalle(k.config), [], false);
    // Eski hatalı kayıttaki yabancı anket/birim kopyaya taşınmaz
    await this.kurumDenetle(user, k.config);
    const ad = `${k.config.name} (kopya)`.slice(0, 80);
    const yeni = await this.repo.insert({
      tenantId: user.tenantId,
      ownerId: user.userId,
      config: { ...k.config, name: ad },
      status: 'draft',
    });
    await this.kaydet(
      user,
      'automation.create',
      yeni,
      { name: ad, copyOf: id },
      ip,
    );
    return { id: yeni };
  }

  async estimate(
    user: SessionUser,
    config: RuleConfig,
  ): Promise<{ events: number }> {
    return {
      events: await this.repo.estimate(
        user.tenantId,
        { ...varsayilanKural(), ...config },
        (await this.perms.forUser(user.userId, user.isSuperAdmin)).scope,
      ),
    };
  }
}
