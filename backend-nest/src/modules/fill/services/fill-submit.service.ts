// Cevabı gönderme (Faz 3 / 3.9d + 3.9e). Sözleşme: fill.ts (submit, Idempotency-Key).
//
// Sıra: aynı anahtar daha önce başarılıysa → 204 (ağ kopmasında tekrar deneme çift kayıt açmaz);
// yetki (token + çerez) → yayın belgesine göre görünürlük + zorunluluk + tip doğrulaması
// (lib/submit-validate) → görünür cevaplar yayındaki tablolara eşlenir (lib/answer-rows) →
// metinler maskelenir (lib/mask, K14) ve asılları şifrelenir → tek işlemde yazılır.
// Metnin ASLI yalnız şifreli durur ('comment-text' anahtarı; "ham yorum gör" izni Faz 4).
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError } from '../../../common/http/api-error.js';
import { encrypt, loadKey } from '../../../common/security/crypto.js';
import { deriveKey } from '../../../common/security/keys.js';
import { tokenHash } from '../../messaging/lib/invite-link.js';
import {
  ActionTriggerService,
  tetikKaydi,
} from '../../automations/services/action-trigger.service.js';
import { ReleaseService } from '../../reports/services/release.service.js';
import {
  cevapSatirlari,
  sureKovasi,
  type SoruEslemesi,
} from '../lib/answer-rows.js';
import { takipAyari, takipKarari } from '../lib/follow-up.js';
import { katla, maskele, type MaskeSozlugu } from '../lib/mask.js';
import { gonderimiDogrula } from '../lib/submit-validate.js';
import { FillRepository } from '../repositories/fill.repository.js';
import { FillAuditService } from './fill-audit.service.js';
import { FillAuthService, fillErrors } from './fill-auth.service.js';

/** Maskeleme sözlüğü kurum başına bu kadar süre önbellekte. */
const SOZLUK_OMRU_MS = 10 * 60_000;

@Injectable()
export class FillSubmitService {
  constructor(
    private readonly auth: FillAuthService,
    private readonly repo: FillRepository,
    private readonly cfg: ConfigService,
    private readonly release: ReleaseService,
    private readonly denetim: FillAuditService,
    private readonly aksiyon: ActionTriggerService,
  ) {}

  private anahtar?: Buffer;
  private yorumAnahtari(): Buffer {
    this.anahtar ??= deriveKey(
      loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')),
      'comment-text',
    );
    return this.anahtar;
  }

  private sozlukler = new Map<string, { s: MaskeSozlugu; bitis: number }>();

  /** Kurumun kişilerinden maskeleme sözlüğü (adlar, soyadlar, siciller). */
  async sozluk(tenantId: string): Promise<MaskeSozlugu> {
    const v = this.sozlukler.get(tenantId);
    if (v && v.bitis > Date.now()) return v.s;
    const adlar = new Set<string>();
    const soyadlar = new Set<string>();
    const siciller = new Set<string>();
    for (const p of await this.repo.maskWords(tenantId)) {
      // "Ayşe Nur" gibi çok kelimeli adın her parçası ayrı ad sayılır
      for (const a of katla(p.first_name).split(/\s+/))
        if (a.length >= 2) adlar.add(a);
      for (const a of katla(p.last_name).split(/\s+/))
        if (a.length >= 2) soyadlar.add(a);
      if (p.external_ref && p.external_ref.length >= 3)
        siciller.add(p.external_ref.toUpperCase());
    }
    const s = { adlar, soyadlar, siciller };
    this.sozlukler.set(tenantId, { s, bitis: Date.now() + SOZLUK_OMRU_MS });
    return s;
  }

  async submit(
    token: string,
    cerez: unknown,
    body: { answers: Record<string, unknown>; other: Record<string, string> },
    idemKey: string | null,
    ip: string | null = null,
  ): Promise<void> {
    // Aynı anahtarla tekrar (ilk istek yazıldı ama yanıt ulaşmadı): sessizce başarılı.
    const anahtar = idemKey
      ? `fill:${tokenHash(token).toString('hex').slice(0, 32)}:${idemKey.slice(0, 100)}`
      : null;
    const { davet } = await this.yetkiYaDaTekrar(token, cerez, anahtar);
    if (!davet) return;

    const diger = body.other ?? {};
    const dogrulama = gonderimiDogrula(davet.definition, body.answers, diger);
    if (Object.keys(dogrulama.hatalar).length > 0) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        dogrulama.hatalar,
      );
    }

    const esleme = new Map<string, SoruEslemesi>();
    const tersler = new Set<string>();
    const etiketler = new Map<string, string>();
    for (const q of await this.repo.questionMap(davet.version_id)) {
      esleme.set(q.client_id, {
        id: q.id,
        type: q.type,
        options: new Map(q.options.map((o) => [o.value, o.id])),
        rows: new Map(q.rows.map((r) => [r.key, r.id])),
      });
      if (q.reverse) tersler.add(q.client_id);
      if (q.text) etiketler.set(q.client_id, q.text);
    }
    const sozluk = await this.sozluk(davet.tenant_id);
    const satirlar = cevapSatirlari(
      dogrulama.gorunurCevaplar,
      diger,
      esleme,
    ).map((s) => {
      if (!s.text) return s;
      const m = maskele(s.text, sozluk);
      return {
        ...s,
        yorum: {
          ct: encrypt(s.text, this.yorumAnahtari()),
          masked: m.masked,
          entities: { ...m.entities, ...(s.field ? { field: s.field } : {}) },
        },
      };
    });

    // Otomatik gönderimde "İletişime geçelim mi?" → Evet ise takip satırı (Faz 4 / 4.11)
    const karar =
      davet.rule_id && davet.privacy_mode === 'named'
        ? takipKarari(
            takipAyari(davet.follow_cfg),
            dogrulama.gorunurCevaplar,
            esleme,
          )
        : null;

    // Aksiyon tetikleyicisi: isimli gönderimde cevapla AYNI işlemde yeniden deneme satırı yazılır (göç 071),
    // süreç kesilse de zamanlayıcı tekrar dener. Yalnız sayısal cevaplar + iletişim onayı saklanır.
    const tetik =
      davet.privacy_mode === 'named'
        ? tetikKaydi(
            {
              tenantId: davet.tenant_id,
              surveyId: davet.survey_id,
              waveId: davet.wave_id,
              personId: davet.person_id,
              invitationId: davet.invitation_id,
              privacyMode: davet.privacy_mode,
              unitId: davet.unit_id_snap,
              unitPath: davet.unit_path_snap,
            },
            dogrulama.gorunurCevaplar,
            new Map([...esleme].map(([k, v]) => [k, v.type])),
            tersler,
            etiketler,
          )
        : null;

    const ok = await this.repo.submit({
      d: davet,
      takip:
        karar && davet.rule_id
          ? { ruleId: davet.rule_id, low: karar.low }
          : null,
      idemKey: anahtar,
      durationBucket: sureKovasi(davet.started_at ?? null, new Date()),
      satirlar,
      tetik,
    });
    if (!ok) throw fillErrors.completed();
    await this.denetim.yaz(davet, 'fill.submitted', ip);
    // Anonim cevap raporda eşik + adım kuralıyla görünür olur (Faz 4, K2)
    await this.release.afterSubmit(davet.wave_id);
    // Kuraldan otomatik aksiyon (yalnız isimli gönderim); hata cevabı bozmaz. Başarılıysa yeniden deneme satırı silinir,
    // değilse zamanlayıcı tekrar dener (aksiyon açma tekil indeksle korunur, tekrar çalışmak çift kayıt açmaz).
    if (tetik) await this.aksiyon.hemenDene(tetik);
  }

  /**
   * Yetki; ama davet zaten doldurulmuşsa ve bu anahtar o gönderimin anahtarıysa hata yerine
   * "tekrar" sayılır (davet: null → 204).
   */
  private async yetkiYaDaTekrar(
    token: string,
    cerez: unknown,
    anahtar: string | null,
  ) {
    try {
      return await this.auth.yetki(token, cerez);
    } catch (e) {
      const tamam =
        e instanceof ApiError &&
        (e.getResponse() as { code?: string }).code === 'INVITATION_COMPLETED';
      if (tamam && anahtar) {
        const kiraci = await this.auth.kiraci(token);
        if (kiraci && (await this.repo.submitKeyUsed(kiraci, anahtar)))
          return { davet: null };
      }
      throw e;
    }
  }
}
