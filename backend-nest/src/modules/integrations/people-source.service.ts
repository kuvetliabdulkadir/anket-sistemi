// Kişi kaynağı: şirket sisteminden (ÇİP) kişi ve birim listesini API ile ÇEKER, senkron çekirdeğine verir.
//
// Akış (her çalışma): [birimler varsa] çek → birim planı → uygula
//                     kişiler çek → eşle (birim kodu → birim) → plan → emniyet eşiği → uygula
// Excel ile aynı çekirdek (sync modülü): eşleşme sicil/cari kod, sonra telefon. Çalışmalar
// people.import_batches'e source = 'pull' olarak yazılır; satır sonuçları rapor ekranında görünür.
//
// Kurallar:
//   - Gelen kişiler 'integration' kaynağına bağlanır: kimlik alanları artık panelden değişmez.
//   - Olası tekrar (aynı ad, farklı numara) tahminle yazılmaz: atlanır, raporda görünür.
//   - "Listede olmayanı pasife al" yalnız şirket sisteminden gelmiş kişilere uygulanır. Tek
//     seferde bunların %20'sinden fazlası pasife düşecekse çalışma DURUR (blocked); bir yönetici
//     ekrandan onaylarsa aynı parti uygulanır. Boş liste dönen bir hata herkesi kapatamasın diye.
//   - Zamanlanmış çalışma bağlantıyı kaydeden süper yönetici adına yapılır (denetim onun adıyla).
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { integrationHttp, integrationTarget, IntegrationTargetError } from '../../common/security/integration-http.js';
import { createHash } from 'node:crypto';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/http/api-error.js';
import { decrypt, encrypt, loadKey } from '../../common/security/crypto.js';
import { deriveKey } from '../../common/security/keys.js';
import { fold } from '../../common/text/text.js';
import type { SessionUser } from '../auth/repositories/auth.repository.js';
import { PermissionsService } from '../auth/services/permissions.service.js';
import { normalizePerson } from '../people/lib/person-rules.js';
import { PeopleCryptoService } from '../people/services/people-crypto.service.js';
import { SchedulerService } from '../scheduler/services/scheduler.service.js';
import { buildPlan } from '../sync/lib/plan.js';
import { buildUnitPlan } from '../sync/lib/unit-plan.js';
import { SyncRepository } from '../sync/repositories/sync.repository.js';
import { SyncApplyService } from '../sync/services/sync-apply.service.js';
import { UnitApplyService } from '../sync/services/unit-apply.service.js';
import type { SourceRow } from '../sync/sync.types.js';
import {
  EN_COK_KAYIT,
  VARSAYILAN_BIRIM_ALANLARI,
  VARSAYILAN_KISI_ALANLARI,
  birimSatirlari,
  kisiSatirlari,
  listeCikar,
  type BirimAlanlari,
  type KisiAlanlari,
} from './lib/source-map.js';
import {
  PeopleSourceRepository,
  type KaynakSatiri,
} from './people-source.repository.js';

/** Ekrandaki sıklık seçenekleri (dakika); 0 = yalnız elle. */
export const SIKLIKLAR = [0, 15, 60, 360, 1440] as const;
/** Bu oranın üstünde kişi pasife düşecekse çalışma onay bekler. */
export const EMNIYET_ORANI = 0.2;
const ZAMAN_ASIMI_MS = 20_000;
const EN_BUYUK_YANIT = 20 * 1024 * 1024;

export interface KaynakAyari {
  peoplePath: string;
  unitsPath: string;
  fields: KisiAlanlari;
  unitFields: BirimAlanlari;
  defaultType: string;
  defaultUnitType: string;
  intervalMinutes: number;
  deactivateMissing: boolean;
}

export interface KaynakGorunumu extends KaynakAyari {
  enabled: boolean;
  baseUrl: string;
  secretSet: boolean;
  secretLast4: string | null;
  lastRunAt: string | null;
  lastStatus: 'ok' | 'blocked' | 'failed' | null;
  lastError: string | null;
  lastBatchId: string | null;
}

export interface KaydetGirdisi extends KaynakAyari {
  enabled: boolean;
  baseUrl: string;
  /** Boş ya da yok: kayıtlı anahtar korunur. */
  secret?: string;
}

export interface CalismaSonucu {
  status: 'ok' | 'blocked' | 'failed';
  error: string | null;
  units: {
    batchId: string;
    created: number;
    updated: number;
    skipped: number;
    errors: number;
  } | null;
  people: {
    batchId: string;
    received: number;
    added: number;
    updated: number;
    unchanged: number;
    skipped: number;
    deactivated: number;
    errors: number;
  } | null;
  /** status = blocked: kaç kişi pasife düşecekti, kaç kişiden. */
  blocked: { missing: number; total: number } | null;
}

const VARSAYILAN: KaynakAyari = {
  peoplePath: '/people',
  unitsPath: '',
  fields: VARSAYILAN_KISI_ALANLARI,
  unitFields: VARSAYILAN_BIRIM_ALANLARI,
  defaultType: '',
  defaultUnitType: '',
  intervalMinutes: 0,
  deactivateMissing: false,
};

/** Çekme sırasında oluşan, ekrana olduğu gibi yazılabilen hata. */
class KaynakHatasi extends Error {}

const hata = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
  running: () => new ApiError(HttpStatus.CONFLICT, 'SYNC_RUNNING'),
  notBlocked: () => new ApiError(HttpStatus.CONFLICT, 'SYNC_NOT_BLOCKED'),
};

@Injectable()
export class PeopleSourceService {
  private readonly log = new Logger('PeopleSource');
  private anahtar?: Buffer;
  /** Aynı kurumda iki çalışma üst üste binmesin (elle + zamanlı). */
  private readonly calisan = new Set<string>();

  constructor(
    private readonly repo: PeopleSourceRepository,
    private readonly sync: SyncRepository,
    private readonly applier: SyncApplyService,
    private readonly unitApplier: UnitApplyService,
    private readonly crypto: PeopleCryptoService,
    private readonly perms: PermissionsService,
    private readonly audit: AuditService,
    private readonly cfg: ConfigService,
    scheduler: SchedulerService,
  ) {
    scheduler.adimEkle((_simdi, kiraci) => this.zamanli(kiraci));
  }

  // --- Ayar ---

  async view(user: SessionUser): Promise<KaynakGorunumu> {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const k = await this.repo.get(user.tenantId, 'people');
    return {
      ...this.ayar(k),
      enabled: k?.enabled ?? false,
      baseUrl: k?.base_url ?? '',
      secretSet: !!k?.secret_enc,
      secretLast4: k?.secret_last4 ?? null,
      lastRunAt: k?.last_run_at ? k.last_run_at.toISOString() : null,
      lastStatus: k?.last_status ?? null,
      lastError: k?.last_error ?? null,
      lastBatchId: k?.last_batch_id ?? null,
    };
  }

  async save(
    user: SessionUser,
    g: KaydetGirdisi,
    ip: string | null,
  ): Promise<KaynakGorunumu> {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const eski = await this.repo.get(user.tenantId, 'people');
    const baseUrl = g.baseUrl.trim().replace(/\/+$/, '');
    const secret = g.secret?.trim() ?? '';
    const f: Record<string, string> = {};
    if (baseUrl) {
      try {
        integrationTarget(baseUrl, this.cfg.get<string>('PEOPLE_SOURCE_ALLOWED_TARGETS'));
      } catch (e) {
        if (!(e instanceof IntegrationTargetError)) throw e;
        f.baseUrl = 'format';
      }
    }
    if (g.enabled && !baseUrl) f.baseUrl = 'required';
    // Adres değişince eski anahtar yeni adrese gönderilmesin: yeniden girilmeli.
    const adresDegisti = !!eski?.base_url && eski.base_url !== baseUrl;
    if (g.enabled && !secret && (!eski?.secret_enc || adresDegisti))
      f.secret = 'required';
    if (!g.peoplePath.trim()) f.peoplePath = 'required';
    if (!g.fields.phone.trim()) f['fields.phone'] = 'required';
    if (!g.fields.firstName.trim()) f['fields.firstName'] = 'required';
    if (!g.fields.unit.trim()) f['fields.unit'] = 'required';
    if (!(SIKLIKLAR as readonly number[]).includes(g.intervalMinutes))
      f.intervalMinutes = 'range';
    if (Object.keys(f).length) throw hata.validation(f);

    const ayar: KaynakAyari = {
      peoplePath: g.peoplePath.trim(),
      unitsPath: g.unitsPath.trim(),
      fields: g.fields,
      unitFields: g.unitFields,
      defaultType: g.defaultType.trim(),
      defaultUnitType: g.defaultUnitType.trim(),
      intervalMinutes: g.intervalMinutes,
      deactivateMissing: g.deactivateMissing,
    };
    const gizli = secret
      ? { enc: encrypt(secret, this.key()), last4: secret.slice(-4) }
      : adresDegisti
        ? null
        : undefined;

    await this.repo.save(user.tenantId, 'people', {
      enabled: g.enabled,
      baseUrl: baseUrl || null,
      settings: ayar as unknown as Record<string, unknown>,
      actorId: user.userId,
      secret: gizli,
    });
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.peopleSource',
        subjectType: 'setting',
        subjectId: 'people_source',
        meta: {
          enabled: g.enabled,
          baseUrl: baseUrl || null,
          intervalMinutes: g.intervalMinutes,
          deactivateMissing: g.deactivateMissing,
          secretChanged: gizli !== undefined,
        },
        ip,
      }),
    );
    return this.view(user);
  }

  // --- Deneme: çeker, YAZMAZ ---

  async test(user: SessionUser): Promise<{
    ok: boolean;
    error: string | null;
    people: number | null;
    units: number | null;
    sample: {
      name: string;
      phoneLast4: string;
      externalRef: string;
      unit: string;
      unitFound: boolean;
    }[];
  }> {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const k = await this.repo.get(user.tenantId, 'people');
    try {
      const { ayar, url, gizli } = this.baglanti(k);
      const kisiler = await this.cek(url, ayar.peoplePath, gizli);
      const birimler = ayar.unitsPath
        ? await this.cek(url, ayar.unitsPath, gizli)
        : null;
      const kodlar = await this.repo.unitCodes(user.tenantId);
      // Birimler de çekiliyorsa henüz bizde olmayan kodlar da bulunmuş sayılır
      const gelenKodlar = new Set(
        birimler
          ? birimSatirlari(birimler, ayar.unitFields, '').map((b) =>
              b.code.toLowerCase(),
            )
          : [],
      );
      const satirlar = kisiSatirlari(
        kisiler.slice(0, 5),
        ayar.fields,
        kodlar,
        ayar.defaultType,
      );
      return {
        ok: true,
        error: null,
        people: kisiler.length,
        units: birimler ? birimler.length : null,
        sample: satirlar.map((s) => ({
          name: `${s.firstName} ${s.lastName}`.trim(),
          phoneLast4: s.phone.replace(/\D/g, '').slice(-4),
          externalRef: s.externalRef,
          unit: s.unitRaw,
          unitFound: !!s.unit || gelenKodlar.has(s.unitRaw.toLowerCase()),
        })),
      };
    } catch (e) {
      return {
        ok: false,
        error: this.mesaj(e),
        people: null,
        units: null,
        sample: [],
      };
    }
  }

  // --- Çalıştırma ---

  /** Ekrandan "Şimdi senkronla". */
  async runNow(user: SessionUser, ip: string | null): Promise<CalismaSonucu> {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const sonuc = await this.calistir(user.tenantId, user, ip);
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.peopleSourceRun',
        subjectType: 'setting',
        subjectId: 'people_source',
        meta: { status: sonuc.status, batchId: sonuc.people?.batchId ?? null },
        ip,
      }),
    );
    return sonuc;
  }

  /** Emniyet eşiğinde duran çalışmayı onaylar: aynı parti, pasife alma dahil uygulanır. */
  async confirm(
    user: SessionUser,
    batchId: string,
    ip: string | null,
  ): Promise<CalismaSonucu> {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const k = await this.repo.get(user.tenantId, 'people');
    const parti = await this.sync.batchById(user.tenantId, batchId);
    if (
      k?.last_status !== 'blocked' ||
      k.last_batch_id !== batchId ||
      !parti ||
      parti.state !== 'ready'
    )
      throw hata.notBlocked();
    if (this.calisan.has(user.tenantId)) throw hata.running();
    this.calisan.add(user.tenantId);
    try {
      const satirlar = (
        await this.sync.rawRowsOfBatch(user.tenantId, batchId)
      ).map((r) => r.raw as SourceRow);
      const kisi = await this.kisileriUygula(user, batchId, satirlar, true, ip);
      await this.repo.finishRun(user.tenantId, {
        status: 'ok',
        error: null,
        batchId,
      });
      await this.repo.transaction((trx) =>
        this.audit.append(trx, {
          tenantId: user.tenantId,
          actorId: user.userId,
          action: 'setting.peopleSourceRun',
          subjectType: 'import_batch',
          subjectId: batchId,
          meta: { confirmed: true, deactivated: kisi.deactivated },
          ip,
        }),
      );
      return {
        status: 'ok',
        error: null,
        units: null,
        people: { ...kisi, received: satirlar.length },
        blocked: null,
      };
    } finally {
      this.calisan.delete(user.tenantId);
    }
  }

  async runs(user: SessionUser) {
    if (!user.isSuperAdmin) throw hata.forbidden();
    return this.repo.runs(user.tenantId, 20);
  }

  async runIssues(user: SessionUser, batchId: string) {
    if (!user.isSuperAdmin) throw hata.forbidden();
    const rows = await this.repo.runIssues(user.tenantId, batchId, 200);
    return rows.map((r) => ({
      rowNo: r.rowNo,
      name: r.name,
      outcome: r.outcome,
      reason: this.sebep(r.errors),
    }));
  }

  /** Zamanlayıcı adımı: zamanı gelen kaynakları çalıştırır. Dönen sayı turun özetine girer. */
  private async zamanli(kiraci: string | null): Promise<number> {
    const gelenler = await this.repo.claimDue(kiraci);
    for (const g of gelenler) {
      const user = this.sistemKullanicisi(g.tenantId, g.actorId);
      try {
        await this.calistir(g.tenantId, user, null);
      } catch (e) {
        // calistir hatayı zaten kaydeder; burada yalnız beklenmeyen durum (ör. üst üste binme)
        this.log.warn(
          `Kişi kaynağı çalışmadı (kurum ${g.tenantId}): ${this.mesaj(e)}`,
        );
      }
    }
    return gelenler.length;
  }

  private async calistir(
    tenantId: string,
    user: SessionUser,
    ip: string | null,
  ): Promise<CalismaSonucu> {
    if (this.calisan.has(tenantId)) throw hata.running();
    this.calisan.add(tenantId);
    const sonuc: CalismaSonucu = {
      status: 'ok',
      error: null,
      units: null,
      people: null,
      blocked: null,
    };
    try {
      const k = await this.repo.get(tenantId, 'people');
      const { ayar, url, gizli } = this.baglanti(k);

      // 1. Birimler (isteğe bağlı): kişilerin birim kodu karşılık bulsun diye önce
      if (ayar.unitsPath) {
        const kayitlar = await this.cek(url, ayar.unitsPath, gizli);
        sonuc.units = await this.birimleriUygula(user, kayitlar, ayar, ip);
      }

      // 2. Kişiler
      const kayitlar = await this.cek(url, ayar.peoplePath, gizli);
      const kodlar = await this.repo.unitCodes(tenantId);
      const satirlar = kisiSatirlari(
        kayitlar,
        ayar.fields,
        kodlar,
        ayar.defaultType,
      );
      const batchId = await this.partiYaz(
        user,
        'people',
        satirlar,
        await this.kisiPlani(user, satirlar),
      );

      // 3. Emniyet eşiği
      if (ayar.deactivateMissing) {
        const { eksik, toplam } = await this.eksikSay(user, satirlar);
        if (eksik > 0 && (toplam === 0 || eksik > toplam * EMNIYET_ORANI)) {
          sonuc.status = 'blocked';
          sonuc.blocked = { missing: eksik, total: toplam };
          sonuc.people = {
            batchId,
            received: satirlar.length,
            added: 0,
            updated: 0,
            unchanged: 0,
            skipped: 0,
            deactivated: 0,
            errors: 0,
          };
          await this.repo.finishRun(tenantId, {
            status: 'blocked',
            error: null,
            batchId,
          });
          return sonuc;
        }
      }

      const kisi = await this.kisileriUygula(
        user,
        batchId,
        satirlar,
        ayar.deactivateMissing,
        ip,
      );
      sonuc.people = { ...kisi, received: satirlar.length };
      await this.repo.finishRun(tenantId, {
        status: 'ok',
        error: null,
        batchId,
      });
      return sonuc;
    } catch (e) {
      if (e instanceof ApiError) {
        // IMPORT_CONFLICT gibi çekirdek hataları da kayda geçsin
        await this.repo.finishRun(tenantId, {
          status: 'failed',
          error: this.mesaj(e),
          batchId: null,
        });
        throw e;
      }
      sonuc.status = 'failed';
      sonuc.error = this.mesaj(e);
      await this.repo.finishRun(tenantId, {
        status: 'failed',
        error: sonuc.error,
        batchId: null,
      });
      return sonuc;
    } finally {
      this.calisan.delete(tenantId);
    }
  }

  private async birimleriUygula(
    user: SessionUser,
    kayitlar: unknown[],
    ayar: KaynakAyari,
    ip: string | null,
  ): Promise<NonNullable<CalismaSonucu['units']>> {
    const satirlar = birimSatirlari(
      kayitlar,
      ayar.unitFields,
      ayar.defaultUnitType,
    );
    const scope = (await this.perms.forUser(user.userId, true)).scope;
    const plan = buildUnitPlan(
      [...satirlar],
      await this.sync.loadUnitLookup(user.tenantId, scope),
    );
    const hatali = plan.rows.filter((r) => r.status === 'error').length;

    return this.sync.transaction(async (trx) => {
      const batchId = await this.sync.insertBatch(trx, {
        tenantId: user.tenantId,
        createdBy: null,
        source: 'pull',
        entity: 'units',
        fileName: null,
        contentHash: this.ozet(kayitlar),
        columnMap: { kind: 'import' },
        errorCt: hatali,
      });
      await this.sync.insertRows(
        trx,
        batchId,
        satirlar.map((s, i) => ({
          rowNo: s.rowNo,
          raw: s,
          outcome: null,
          errors: plan.rows[i].errors.length > 0 ? plan.rows[i].errors : null,
        })),
      );
      const r = await this.unitApplier.apply(
        trx,
        user,
        batchId,
        plan.rows,
        ip,
        'integration',
      );
      await this.sync.finishBatch(trx, batchId, {
        added: r.created,
        updated: r.updated,
        skipped: r.skipped,
        deactivated: 0,
        errors: hatali,
        state: 'applied',
      });
      return {
        batchId,
        created: r.created,
        updated: r.updated,
        skipped: r.skipped,
        errors: hatali,
      };
    });
  }

  private async kisiPlani(user: SessionUser, satirlar: readonly SourceRow[]) {
    const scope = (await this.perms.forUser(user.userId, true)).scope;
    const refler: string[] = [];
    const bidxler: Buffer[] = [];
    const adlar: { unitId: string; folded: string }[] = [];
    for (const s of satirlar) {
      const n = normalizePerson(s);
      if (n.ref) refler.push(n.ref);
      if (n.phone) bidxler.push(this.crypto.phoneIndex(n.phone));
      if (s.unit)
        adlar.push({ unitId: s.unit, folded: fold(`${n.first} ${n.last}`) });
    }
    const lookup = await this.sync.loadLookup(
      user.tenantId,
      scope,
      satirlar,
      [...new Set(refler)],
      bidxler,
      adlar,
    );
    const { rows } = buildPlan(
      [...satirlar],
      lookup,
      (p) => this.crypto.phoneIndex(p),
      { entegrasyon: true },
    );
    return { scope, plan: rows, lookup };
  }

  private async partiYaz(
    user: SessionUser,
    entity: 'people',
    satirlar: SourceRow[],
    p: Awaited<ReturnType<PeopleSourceService['kisiPlani']>>,
  ): Promise<string> {
    return this.sync.transaction(async (trx) => {
      const id = await this.sync.insertBatch(trx, {
        tenantId: user.tenantId,
        createdBy: null,
        source: 'pull',
        entity,
        fileName: null,
        contentHash: this.ozet(satirlar),
        columnMap: { kind: 'import', columns: {} },
        errorCt: p.plan.filter((r) => r.status === 'error').length,
      });
      await this.sync.insertRows(
        trx,
        id,
        satirlar.map((s, i) => ({
          rowNo: s.rowNo,
          raw: s,
          outcome: null,
          errors: p.plan[i].errors.length > 0 ? p.plan[i].errors : null,
        })),
      );
      return id;
    });
  }

  /** Listede olmayan (pasife düşecek) şirket sistemi kişileri ve toplamı. */
  private async eksikSay(user: SessionUser, satirlar: SourceRow[]) {
    const { scope, plan } = await this.kisiPlani(user, satirlar);
    const kok = await this.repo.rootUnit(user.tenantId);
    if (!kok) return { eksik: 0, toplam: 0 };
    const eslesen = plan.map((r) => r.matchId).filter((x): x is string => !!x);
    const eksik = await this.sync.missing(
      user.tenantId,
      scope,
      kok,
      '',
      eslesen,
      true,
    );
    return {
      eksik: eksik.length,
      toplam: await this.repo.activeIntegrationCount(user.tenantId),
    };
  }

  /** Planı TAZE kurup uygular (önizlemeden beri değişen olabilir). */
  private async kisileriUygula(
    user: SessionUser,
    batchId: string,
    satirlar: SourceRow[],
    pasifeAl: boolean,
    ip: string | null,
  ) {
    const { scope, plan, lookup } = await this.kisiPlani(user, satirlar);
    const kok = pasifeAl ? await this.repo.rootUnit(user.tenantId) : null;
    const r = await this.applier.apply(
      user,
      scope,
      {
        batchId,
        fileName: null,
        plan,
        lookup,
        kaynak: 'integration',
        body: {
          mode: 'upsert',
          decisions: {}, // olası tekrar tahminle yazılmaz
          deactivateMissing: kok ? { unitId: kok, type: '' } : null,
        },
      },
      ip,
    );
    return {
      batchId,
      added: r.added,
      updated: r.updated,
      unchanged: r.unchanged,
      skipped: r.skipped,
      deactivated: r.deactivated,
      errors: plan.filter((x) => x.status === 'error').length,
    };
  }

  // --- Yardımcılar ---

  private ayar(k: KaynakSatiri | null): KaynakAyari {
    const s = (k?.settings ?? {}) as Partial<KaynakAyari>;
    return {
      ...VARSAYILAN,
      ...s,
      fields: { ...VARSAYILAN.fields, ...s.fields },
      unitFields: { ...VARSAYILAN.unitFields, ...s.unitFields },
    };
  }

  private baglanti(k: KaynakSatiri | null) {
    if (!k?.base_url || !k.secret_enc)
      throw new KaynakHatasi(
        'Bağlantı adresi ya da API anahtarı kayıtlı değil.',
      );
    return {
      ayar: this.ayar(k),
      url: k.base_url,
      gizli: decrypt(k.secret_enc, this.key()),
    };
  }

  /** Listeyi çeker. Ağ, HTTP ve biçim hataları ekrana yazılabilir Türkçe mesajla döner. */
  private async cek(
    taban: string,
    yol: string,
    gizli: string,
  ): Promise<unknown[]> {
    try {
      return await integrationHttp(taban, yol, this.cfg.get<string>('PEOPLE_SOURCE_ALLOWED_TARGETS'), {
        headers: {
          Authorization: `Bearer ${gizli}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(ZAMAN_ASIMI_MS),
      }, (yanit) => this.listeYaniti(yanit, yol));
    } catch (e) {
      if (e instanceof KaynakHatasi) throw e;
      if (e instanceof IntegrationTargetError) throw new KaynakHatasi(e.message);
      const ad = (e as Error).name;
      throw new KaynakHatasi(
        ad === 'TimeoutError'
          ? `${yol}: ${ZAMAN_ASIMI_MS / 1000} sn içinde yanıt gelmedi.`
          : `${yol}: sunucuya ulaşılamadı.`,
      );
    }
  }

  private async listeYaniti(yanit: Response, yol: string): Promise<unknown[]> {
    if (yanit.status === 401 || yanit.status === 403)
      throw new KaynakHatasi(
        `${yol}: API anahtarı kabul edilmedi (HTTP ${yanit.status}).`,
      );
    if (!yanit.ok)
      throw new KaynakHatasi(`${yol}: sunucu HTTP ${yanit.status} döndü.`);
    const boy = Number(yanit.headers.get('content-length') ?? 0);
    if (boy > EN_BUYUK_YANIT)
      throw new KaynakHatasi(`${yol}: yanıt çok büyük.`);
    const govde = await yanit.arrayBuffer();
    if (govde.byteLength > EN_BUYUK_YANIT)
      throw new KaynakHatasi(`${yol}: yanıt çok büyük.`);
    let json: unknown;
    try {
      json = JSON.parse(Buffer.from(govde).toString('utf8'));
    } catch {
      throw new KaynakHatasi(`${yol}: yanıt JSON değil.`);
    }
    const liste = listeCikar(json);
    if (!liste)
      throw new KaynakHatasi(
        `${yol}: yanıtta kayıt listesi bulunamadı (dizi ya da items/data bekleniyor).`,
      );
    if (liste.length > EN_COK_KAYIT)
      throw new KaynakHatasi(
        `${yol}: ${liste.length} kayıt geldi, en çok ${EN_COK_KAYIT} kabul edilir.`,
      );
    return liste;
  }

  private sistemKullanicisi(tenantId: string, actorId: string): SessionUser {
    return {
      sessionId: '0',
      userId: actorId,
      tenantId,
      name: 'Kişi kaynağı',
      email: null,
      isSuperAdmin: true,
      mustChangePassword: false,
      stepupAt: null,
      codeStepupAt: null,
      totpConfirmed: false,
      totpPending: false,
    };
  }

  private ozet(v: unknown): Buffer {
    return createHash('sha256').update(JSON.stringify(v)).digest();
  }

  private sebep(errors: unknown): string {
    if (!errors) return '';
    if (Array.isArray(errors))
      return errors
        .map((e) => (e as { message?: string }).message ?? '')
        .filter(Boolean)
        .join('; ');
    if (typeof errors === 'object' && 'reason' in errors)
      return String((errors as { reason: unknown }).reason);
    return '';
  }

  private mesaj(e: unknown): string {
    if (e instanceof KaynakHatasi) return e.message;
    if (e instanceof ApiError)
      return e.code === 'IMPORT_CONFLICT'
        ? 'Bir numara ya da sicil bu sırada başka kayda geçti; hiçbir şey yazılmadı, tekrar deneyin.'
        : `Hata: ${e.code}`;
    this.log.error(e);
    return 'Beklenmeyen hata; sunucu günlüğüne bakın.';
  }

  private key(): Buffer {
    this.anahtar ??= deriveKey(
      loadKey(this.cfg.get<string>('APP_ENCRYPTION_KEY')),
      'integration-secret',
    );
    return this.anahtar;
  }
}
