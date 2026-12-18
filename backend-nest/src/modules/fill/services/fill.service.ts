// Doldurma uçlarının iş kuralları (Faz 3 / 3.9). Sözleşme: frontend/packages/api/src/fill.ts
// Kimlik: linkteki token + bu cihazın çerezi (lib/link-decision.ts). Panel oturumu kullanılmaz.
//
// GET /f/:token sırası:
//   1. biçim → 2. token taze mi / harcanmış mı → 3. davetin durumu (bitti, başlamadı …)
//   4. durum "ok" ise cihaz kararı: bağla / devam / başka cihazda → 5. anket görünümü
// Durum "ok" değilse cihaz bağlanmaz (bitmiş ankete cihaz bağlamanın anlamı yok).
//
// Bağlama GET'te DEĞİL, POST /f/:token/open'da (28 Kasım): e-posta güvenlik tarayıcıları linki
// kişiden önce açıp (JS çalıştırarak) cihaz bağını kendine alıyordu, asıl kişi ankete giremiyordu.
// GET taze linkte anketi gösterir ama linki harcamaz, çerez vermez, "açıldı" saymaz; bağ
// karşılama ekranındaki "Başla" ile kurulur.
import { Injectable } from '@nestjs/common';
import { bindLinkTenant } from '../../../db/tenant-context.js';
import { randomBytes } from 'node:crypto';
import { tokenHash } from '../../messaging/lib/invite-link.js';
import { InviteTokenService } from '../../messaging/services/invite-token.service.js';
import { FillAuditService } from './fill-audit.service.js';
import { FillDraftService, type Taslak } from './fill-draft.service.js';
import {
  anketGorunumu,
  linkDurumu,
  type FillStatus,
} from '../lib/fill-view.js';
import { takipAyari } from '../lib/follow-up.js';
import { linkKarari } from '../lib/link-decision.js';
import {
  FillRepository,
  type DavetSatiri,
} from '../repositories/fill.repository.js';

/** Ayardaki değer bozuksa sol. */
const logoKonumu = (v: string | null): 'left' | 'center' | 'hidden' =>
  v === 'center' || v === 'hidden' ? v : 'left';

const TOKEN_BICIMI = /^[A-Za-z0-9_-]{8,64}$/;
const CEREZ_BICIMI = /^[A-Za-z0-9_-]{43}$/;

export interface CozumSonucu {
  body: {
    status: FillStatus;
    survey?: ReturnType<typeof anketGorunumu>;
    draft?: Taslak;
    opensAt?: string;
    closedAt?: string;
    phoneLast4?: string;
    /** Logo konumu (Ayarlar → Doldurma ekranı); geçersiz linkte yok, ekran sola koyar */
    logoPosition?: 'left' | 'center' | 'hidden';
    /** Destek iletişimi (Ayarlar → Genel); boşsa yok, ekran varsayılan metni gösterir */
    supportContact?: string;
  };
  /** Yeni cihaz: bu değer çereze yazılır. */
  yeniCerez?: string;
}

@Injectable()
export class FillService {
  constructor(
    private readonly repo: FillRepository,
    private readonly tokens: InviteTokenService,
    private readonly drafts: FillDraftService,
    private readonly denetim: FillAuditService,
  ) {}

  /** Çerez bozuksa yok sayılır (dışarıdan uydurma değerle eşleşme denenmesin). */
  private cerez(ham: unknown): string | null {
    return typeof ham === 'string' && CEREZ_BICIMI.test(ham) ? ham : null;
  }

  async resolve(
    token: string,
    hamCerez: unknown,
    ip: string | null = null,
    deneme = 0,
    bagla = false,
  ): Promise<CozumSonucu> {
    if (!TOKEN_BICIMI.test(token)) return { body: { status: 'invalid' } };
    const ozet = tokenHash(token);
    const { harcanmis, davet } = await this.repo.linkBul(ozet);
    if (!davet) return { body: { status: 'invalid' } };
    bindLinkTenant(davet.tenant_id);
    // Kurum belli: yanıtın her dalına logo konumu ve destek iletişimi eklenir (üst bar, Yardım).
    const sonuc = await this.davetCoz(
      davet,
      token,
      ozet,
      harcanmis,
      hamCerez,
      ip,
      deneme,
      bagla,
    );
    return {
      ...sonuc,
      body: {
        ...sonuc.body,
        logoPosition: logoKonumu(davet.logo_position),
        ...(davet.support_contact?.trim()
          ? { supportContact: davet.support_contact.trim() }
          : {}),
      },
    };
  }

  private async davetCoz(
    davet: DavetSatiri,
    token: string,
    ozet: Buffer,
    harcanmis: Awaited<ReturnType<FillRepository['sessionByToken']>>,
    hamCerez: unknown,
    ip: string | null,
    deneme: number,
    bagla: boolean,
  ): Promise<CozumSonucu> {
    const durum = linkDurumu(
      {
        waveState: davet.wave_state,
        opensAt: davet.opens_at,
        closesAt: davet.closes_at,
        progress: davet.progress_state,
      },
      new Date(),
    );
    if (durum.status !== 'ok') return { body: durum };

    const cerez = this.cerez(hamCerez);
    const karar = linkKarari({
      harcanmisOturum: harcanmis,
      tazeDavet: !harcanmis,
      etkinOturumlar: await this.repo.sessionsOf(davet.invitation_id),
      cerezOzeti: cerez ? tokenHash(cerez) : null,
      devralmaAcik: davet.takeover_policy === 'otp',
    });

    switch (karar.tur) {
      case 'gecersiz':
        return { body: { status: 'invalid' } };
      case 'baska_cihaz':
        // Devralma kapalıysa numara da gösterilmez: kod yolu yok (K16).
        return {
          body: {
            status: 'locked_elsewhere',
            phoneLast4: karar.devralmaVar
              ? (davet.phone_last4 ?? undefined)
              : undefined,
          },
        };
      case 'devam':
        await this.repo.touchSession(karar.oturumId);
        break;
      case 'bagla': {
        // Yalnız bakış (GET): bağ kurulmaz, link harcanmaz (e-posta tarayıcısı kişinin yerine geçmesin)
        if (!bagla) return { body: await this.acik(davet) };
        // Cihazda çerez varsa (başka anketten) aynısı kullanılır: tek cihaz = tek gizli değer.
        const gizli = cerez ?? randomBytes(32).toString('base64url');
        const ok = await this.repo.transaction((trx) =>
          this.repo.bind(trx, {
            invitationId: davet.invitation_id,
            ver: davet.token_ver,
            spentHash: ozet,
            nextHash: this.tokens.token(
              davet.invitation_id,
              davet.token_ver + 1,
            ).hash,
            secretHash: tokenHash(gizli),
          }),
        );
        // Aynı anda iki açılış: biri kazandı; kaybeden bir kez yeniden çözer (artık harcanmış token).
        if (!ok)
          return deneme === 0
            ? this.resolve(token, gizli, ip, 1, true)
            : { body: { status: 'invalid' } };
        await this.repo.markOpened(davet.invitation_id);
        // Link bu cihaza ilk kez bağlandı (aynı cihazdan yeniden açılış loga yazılmaz)
        await this.denetim.yaz(davet, 'fill.opened', ip);
        return {
          body: await this.acik(davet),
          yeniCerez: cerez ? undefined : gizli,
        };
      }
    }
    await this.repo.markOpened(davet.invitation_id);
    return { body: await this.acik(davet) };
  }

  /** "Başla": linki bu cihaza bağlar (ilk kez) ya da aynı cihazda devam eder. Yanıt GET ile aynı. */
  open(token: string, hamCerez: unknown, ip: string | null = null): Promise<CozumSonucu> {
    return this.resolve(token, hamCerez, ip, 0, true);
  }

  /**
   * Bekleyen fotoğraflar 24 saatte temizlenir; taslakta kalan kimlikleri gönderimi 400'e düşürmesin
   * diye çıkarılır. Yalnız tanımda tipi "photo" olan sorulara dokunulur.
   */
  private async eskiFotograflariAyikla(davet: string, draft: Taslak, tanim: unknown) {
    const bolumler = (tanim as { sections?: { questions?: { id?: unknown; type?: unknown }[] }[] })?.sections;
    const fotoSorulari = (Array.isArray(bolumler) ? bolumler : [])
      .flatMap((b) => (Array.isArray(b?.questions) ? b.questions : []))
      .filter((q) => q?.type === 'photo' && typeof q.id === 'string')
      .map((q) => q.id as string)
      .filter((k) => Array.isArray(draft.answers[k]));
    if (!fotoSorulari.length) return;
    const duran = await this.repo.livePhotoIds(davet);
    for (const k of fotoSorulari) {
      draft.answers[k] = (draft.answers[k] as unknown[]).filter((id) => typeof id === 'string' && duran.has(id));
    }
  }

  /** Açık anket + varsa yarım cevap (kaldığı yerden devam). */
  private async acik(d: DavetSatiri): Promise<CozumSonucu['body']> {
    const draft = await this.drafts.read(d.invitation_id, d.version_id);
    if (draft) await this.eskiFotograflariAyikla(d.invitation_id, draft, d.definition);
    return {
      status: 'ok',
      survey: anketGorunumu(d.survey_title, d.definition ?? {}, {
        privacy: d.privacy_mode,
        minGroup: d.min_group,
        closesAt: d.closes_at,
        // Anonimde iletişim onayı sorulmaz: onay kişiyi cevabıyla eşleştirirdi
        contactConsent:
          !!d.rule_id && d.privacy_mode === 'named' && takipAyari(d.follow_cfg) !== null,
      }),
      ...(draft ? { draft } : {}),
    };
  }
}
