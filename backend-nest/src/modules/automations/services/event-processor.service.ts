// Olay → kural işleme (Faz 3 / 3.11c). Bir olay geldiğinde (Excel içe aktarma) aynı olay türüne
// bakan her kural için ya tek kişilik isimli gönderim PLANLANIR ya da sebebiyle ATLANIR.
// Planlanan gönderimi zamanı gelince zamanlayıcı başlatır (davet SMS'i, hatırlatma, süre dolumu).
//
// Sıra (ilk tutan sebep yazılır):
//   kural duraklatılmış → paused        (sahibi anketin sahibi değil ya da gönderim izni yok
//                                         → kural kendiliğinden duraklatılır: sebep permission,
//                                           denetim kaydı (sistem) + sahibine zil)
//   olay geçerlilik aralığı / birim / işlem türü dışında → filter
//   olayda telefon yok → no_phone        kaçıncı tekrar aralık dışı (K17) → filter
//   kişi yok ve "oluştur" kapalı → filter
//   kişi kuralın kitlesinde ya da sahibin güncel kapsamında değil → filter   kişi pasif ya da seçili kanalların hiçbirine izni yok → no_consent
//   bu kuraldan son N günde davet aldı → frequency   son N günde başka anket aldı → recent
// Anonim ankette gönderim anonim açılır (kişi bağlantısı izin katmanında gizli, rapor eşik + partiyle).
import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ulasilamaz } from '../../dispatch/lib/audience.js';
import { scopeCovers, scopeCoversPerson, typesAllow, type Scope } from '../../auth/lib/scope.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import {
  gecerliMi,
  gonderimAni,
  siraUygun,
  type RuleConfig,
} from '../lib/rule-rules.js';
import {
  EventsRepository,
  type IslenecekKural,
  type OlayKaydi,
} from '../repositories/events.repository.js';

export interface IslemSonucu {
  planned: number;
  skipped: number;
}

@Injectable()
export class EventProcessorService {
  private readonly log = new Logger('Otomasyon');

  constructor(
    private readonly repo: EventsRepository,
    private readonly perms: PermissionsService,
    private readonly zil: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Kural sahibi bu kuralla gönderim açabilir mi: anketin sahibi + isimli ankette dispatch.named,
   * anonimde dispatch.send (elle gönderimle aynı izinler).
   * Yetkiliyse GÜNCEL kapsamı döner (her olayda yeniden hesaplanır: sonradan daraltılan
   * yöneticinin kuralı kapsam dışına gönderemez); değilse null.
   */
  private async sahipKapsami(k: IslenecekKural): Promise<Scope | null> {
    if (!k.owner_ok) return null;
    const y = await this.perms.forUser(k.owner_id, k.owner_super);
    const izin = k.anonim ? 'dispatch.send' : 'dispatch.named';
    return k.owner_super || y.permissions.includes(izin) ? y.scope : null;
  }

  /** Olayı uygun kurallara uygular. `sadeceKural` verilirse yalnız o kural (test). */
  async process(
    eventId: string,
    simdi = new Date(),
    sadeceKural?: string,
  ): Promise<IslemSonucu> {
    const e = await this.repo.event(eventId);
    if (!e) return { planned: 0, skipped: 0 };
    const sonuc: IslemSonucu = { planned: 0, skipped: 0 };
    for (const k of await this.repo.rulesFor(
      e.tenant_id,
      e.event_type,
      sadeceKural,
    )) {
      try {
        if (await this.kural(e, k, simdi)) sonuc.planned++;
        else sonuc.skipped++;
      } catch (err) {
        // Bir kuralın hatası diğerlerini durdurmasın
        this.log.error(
          `Olay ${eventId}, kural ${k.id}: ${(err as Error).message}`,
        );
      }
    }
    return sonuc;
  }

  /** Tek kural: planlandıysa true. */
  private async kural(
    e: OlayKaydi,
    k: IslenecekKural,
    simdi: Date,
  ): Promise<boolean> {
    const c: RuleConfig = k.config;
    const birimYollari = await this.repo.unitPaths(e.tenant_id, c.units ?? []);
    const kapsam = k.status === 'active' ? await this.sahipKapsami(k) : null;
    const yetkili = kapsam !== null;
    let durduruldu = false;
    const sonuc = await this.repo.transaction(async (trx) => {
      const atla = async (sebep: string, kisi: string | null = null) => {
        await this.repo.skip(trx, k.id, e.id, kisi, sebep);
        return false;
      };
      if (k.status === 'paused') return atla('paused');
      if (!yetkili) {
        // Sistem duraklatması: sebep ve denetim kaydı yazılır (kim: sistem, actorId yok)
        if (await this.repo.pauseRule(trx, k.id)) {
          durduruldu = true;
          await this.audit.append(trx, {
            tenantId: e.tenant_id,
            actorId: null,
            action: 'automation.pause',
            subjectType: 'automation',
            subjectId: k.id,
            meta: { reason: 'permission' },
          });
        }
        return atla('paused');
      }
      if (!gecerliMi(e.occurred_on, c)) return atla('filter');
      if (
        birimYollari.length &&
        !(
          e.dealer_path &&
          birimYollari.some(
            (p) => e.dealer_path === p || e.dealer_path!.startsWith(`${p}.`),
          )
        )
      ) {
        return atla('filter');
      }
      if (c.category && e.category !== c.category) return atla('filter');
      if (!e.phone_bidx) return atla('no_phone');
      // Kaçıncı tekrar (K17): ör. yalnız ilk alışveriş; aralık dışıysa süzgece uymadı
      if (
        c.occurrence &&
        !siraUygun(
          await this.repo.previousCount(trx, e, c.occurrence),
          c.occurrence,
        )
      ) {
        return atla('filter');
      }

      let kisi = await this.repo.personByPhone(trx, e.tenant_id, e.phone_bidx);
      if (!kisi) {
        if (!c.createMissing) return atla('filter');
        // Kapsam dışına kişi açılmaz: yeni müşteri bayiye, bayi yoksa kök birime yazılır
        const hedefKapsamda = e.dealer_path ? scopeCovers(kapsam!, e.dealer_path) : kapsam!.allUnits;
        if (!hedefKapsamda || !typesAllow(kapsam!, ['customer'])) return atla('filter');
        kisi = await this.repo.createCustomer(trx, e);
      }
      // Kişi sahibin GÜNCEL kapsamında değilse kuralın kitlesinde sayılmaz (boş birim süzgeci dahil)
      if (!scopeCoversPerson(kapsam!, kisi.unit_path, kisi.roles)) return atla('filter', kisi.id);
      if (c.personType !== 'any' && !kisi.roles.includes(c.personType))
        return atla('filter', kisi.id);
      // Kişi aktif olmalı ve seçili kanallardan en az birine ulaşılabilmeli (planlı gönderimle aynı kural)
      if (
        !kisi.active ||
        ulasilamaz(
          {
            id: kisi.id,
            name: kisi.first_name,
            hasPhone: true, // kişi telefonla bulundu
            smsOk: kisi.sms_ok,
            waOk: kisi.wa_ok,
            hasEmail: kisi.has_email,
            emailOk: kisi.email_ok,
          },
          c.channels,
        )
      )
        return atla('no_consent', kisi.id);
      if (
        c.frequencyDays &&
        (await this.repo.recentFromRule(trx, k.id, kisi.id, c.frequencyDays))
      ) {
        return atla('frequency', kisi.id);
      }
      if (
        c.recentDays &&
        (await this.repo.recentAny(trx, kisi.id, c.recentDays))
      )
        return atla('recent', kisi.id);
      if (!k.version_id) return atla('filter', kisi.id); // anket artık yayında değil

      const opens = gonderimAni(e.occurred_at, c, simdi);
      const closes = new Date(opens.getTime() + c.linkDays * 86_400_000);
      await this.repo.plan(trx, {
        k,
        tenantId: e.tenant_id,
        eventId: e.id,
        kisi,
        opens,
        closes,
      });
      return true;
    });
    // İşlem bittikten sonra: zil yazılamazsa olay işleme bozulmaz (NotificationsService hatayı yutar)
    if (durduruldu)
      await this.zil.ekle({
        tenantId: e.tenant_id,
        userId: k.owner_id,
        kind: 'rule_paused',
        text: `Otomatik gönderim "${c.name}" duraklatıldı: kural sahibi anketin sahibi değil ya da gönderim yetkisi yok. Yetki düzelince kuralı devam ettirin.`,
        href: `/gonderimler/otomatik/${k.id}`,
        dedupeKey: `rule_paused:${k.id}:permission:${Date.now()}`,
      });
    return sonuc;
  }
}
