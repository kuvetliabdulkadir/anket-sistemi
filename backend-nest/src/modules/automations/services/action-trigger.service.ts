// Tetikleyici 1: bir cevap gelince, ankete bağlı aktif aksiyon kurallarını değerlendirir ve uyanlar için aksiyon açar.
// Yalnız İSİMLİ gönderimlerde çalışır (anonim cevap tek başına aksiyona bağlanmaz; toplu tetikleyici sonraki adım).
// Hata cevabı bozmaz: kural bazında yutulur ve loglanır. Kalıcı yeniden deneme (göç 071): cevapla aynı işlemde
// act.trigger_retries satırı yazılır; başarıda silinir, hatada zamanlayıcı katlanan aralıkla dener.
// Toplam 8 deneme = 1 anlık (hemenDene) + 7 zamanlayıcı; sonra satır kalır, Sistem kartında sayılır (TEKRAR_SINIRI).
// Yönlendirme: sıralı satırlar, ilk uyan; hedef bulunamazsa (yönetici yok vb.) sonraki satıra geçilir.
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PortalService } from '../../portal/portal.service.js';
import { SchedulerService } from '../../scheduler/services/scheduler.service.js';
import { ActionNotifyService } from '../../actions/services/action-notify.service.js';
import {
  dusukSorular,
  kosulSaglandi,
  yolCoz,
  type YolBaglami,
  type YolSatiri,
} from '../lib/action-routing.js';
import { ActionRulesRepository } from '../repositories/action-rules.repository.js';

export interface TetikBaglami {
  tenantId: string;
  surveyId: string;
  waveId: string;
  personId: string;
  invitationId: string;
  privacyMode: string;
  unitId: string;
  unitPath: string;
}

/** Yeniden deneme satırında saklanan bağlam (göç 071): koşul için yalnız sayısal cevaplar + iletişim onayı + ters puan bilgisi */
export interface TetikKaydi {
  c: TetikBaglami;
  answers: Record<string, number | string>;
  types: Record<string, string>;
  reverses?: string[];
  labels?: Record<string, string>;
}

/** Cevaplardan koşulun kullandığı kısmı ayıklar; yorum ve serbest metin saklanmaz. */
export function tetikKaydi(
  c: TetikBaglami,
  answers: Record<string, unknown>,
  tipler: ReadonlyMap<string, string>,
  tersler?: ReadonlySet<string>,
  etiketler?: ReadonlyMap<string, string>,
): TetikKaydi {
  const a: Record<string, number | string> = {};
  const t: Record<string, string> = {};
  const r: string[] = [];
  const l: Record<string, string> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (typeof v === 'number') {
      a[k] = v;
      const tip = tipler.get(k);
      if (tip) t[k] = tip;
      if (tersler?.has(k)) r.push(k);
      const et = etiketler?.get(k);
      if (et) l[k] = et.slice(0, 140);
    } else if (k === '__consent' && typeof v === 'string') a[k] = v;
  }
  return {
    c,
    answers: a,
    types: t,
    ...(r.length ? { reverses: r } : {}),
    ...(Object.keys(l).length ? { labels: l } : {}),
  };
}

@Injectable()
export class ActionTriggerService implements OnModuleInit {
  private readonly log = new Logger('AksiyonKuralı');

  constructor(
    private readonly repo: ActionRulesRepository,
    private readonly bildirim: ActionNotifyService,
    private readonly portal: PortalService,
    private readonly scheduler: SchedulerService,
  ) {}

  onModuleInit(): void {
    this.scheduler.adimEkle((_simdi, kiraci) => this.tekrarTuru(kiraci));
  }

  /** Cevap isteği içinde ilk deneme: başarılıysa satır silinir, değilse zamanlayıcıya kalır. Hata fırlatmaz. */
  async hemenDene(k: TetikKaydi): Promise<void> {
    try {
      const hata = await this.calistir(k);
      if (hata) await this.repo.tekrarErtele(k.c.invitationId, hata);
      else await this.repo.tekrarSil(k.c.invitationId);
    } catch (e) {
      // satır duruyor (next_try_at varsayılanı 2 dk sonra): zamanlayıcı dener
      this.log.warn(`Aksiyon tetikleyicisi ertelendi: ${(e as Error).message}`);
    }
  }

  /** Zamanlayıcı adımı: zamanı gelmiş yeniden deneme satırları. Döner: başarıyla kapanan satır sayısı. */
  async tekrarTuru(kiraci: string | null): Promise<number> {
    let biten = 0;
    for (const s of await this.repo.tekrarBekleyenler(kiraci)) {
      try {
        const hata = await this.calistir(s.context as TetikKaydi);
        if (hata) {
          await this.repo.tekrarErtele(s.invitationId, hata);
        } else {
          await this.repo.tekrarSil(s.invitationId);
          biten++;
        }
      } catch (e) {
        await this.repo.tekrarErtele(s.invitationId, (e as Error).message).catch(() => undefined);
      }
    }
    return biten;
  }

  private calistir(k: TetikKaydi): Promise<string | null> {
    return this.afterSubmit(
      k.c,
      k.answers,
      new Map(Object.entries(k.types)),
      k.reverses ? new Set(k.reverses) : undefined,
      k.labels ? new Map(Object.entries(k.labels)) : undefined,
    );
  }

  async afterSubmit(
    c: TetikBaglami,
    answers: Record<string, unknown>,
    tipler: ReadonlyMap<string, string>,
    tersler?: ReadonlySet<string>,
    etiketler?: ReadonlyMap<string, string>,
  ): Promise<string | null> {
    if (c.privacyMode !== 'named') return null;
    const contactConsent: 'yes' | 'no' | null =
      answers['__consent'] === 'yes' ? 'yes' : answers['__consent'] === 'no' ? 'no' : null;
    const kurallar = await this.repo.aktifler(c.tenantId, c.surveyId);
    if (!kurallar.length) return this.otomatik(c, answers, tipler, tersler, etiketler, contactConsent);
    const alanlar = await this.repo.olayAlanlari(c.waveId, c.personId);
    let hata: string | null = null; // dolu → yeniden denenir (aksiyon açma tekil indeksle güvenli: tekrar çalışmak çift kayıt açmaz)
    for (const k of kurallar) {
      try {
        if (!kosulSaglandi(k.condition, answers, tipler, tersler)) continue;
        // Yönlendirme hedef bulamazsa anketi oluşturan (yedek sorumlu): düşük puan sessizce kaybolmaz
        const sorumlu = (await this.sorumluBul(c, k.routes, alanlar)) ?? (await this.repo.anketBilgisi(c.tenantId, c.surveyId))?.ownerId ?? null;
        if (!sorumlu) continue;
        const id = await this.repo.aksiyonAc({
          tenantId: c.tenantId,
          ownerId: sorumlu,
          title: k.titleTpl,
          description: k.descTpl,
          unitId: c.unitId,
          waveId: c.waveId,
          surveyId: c.surveyId,
          priority: k.priority,
          dueDays: k.dueDays,
          ruleId: k.id,
          invitationId: c.invitationId,
          contactConsent,
        });
        if (id) await this.portal.kuyrugaAl(c.tenantId, id);
        if (id)
          this.bildirim.atandi({ actionId: id, ownerId: sorumlu, atayan: 'Otomatik kural', baslik: k.titleTpl, sonTarih: null });
      } catch (e) {
        hata = `Kural ${k.id} aksiyon açamadı: ${(e as Error).message}`;
        this.log.warn(hata);
      }
    }
    return hata;
  }

  /**
   * Kuralsız otomatik mod (göç 067): kurum ayarı açıksa ve ankette elle kural yoksa varsayılanlar çalışır.
   * Düşük puan (eşik altı) ve "iletişime geçelim: evet" aynı cevapta birlikteyse TEK aksiyon açar;
   * sorumlu = cevaplayan birimin yöneticisi, yoksa anketi oluşturan. Hata cevabı bozmaz.
   */
  private async otomatik(
    c: TetikBaglami,
    answers: Record<string, unknown>,
    tipler: ReadonlyMap<string, string>,
    tersler: ReadonlySet<string> | undefined,
    etiketler: ReadonlyMap<string, string> | undefined,
    contactConsent: 'yes' | 'no' | null,
  ): Promise<string | null> {
    try {
      const ayar = await this.repo.otomatikAyar(c.tenantId);
      if (!ayar.enabled) return null;
      const anket = await this.repo.anketBilgisi(c.tenantId, c.surveyId);
      if (!anket) return null;
      const dusukler = dusukSorular(ayar.threshold, answers, tipler, tersler);
      const dusuk = dusukler.length > 0;
      const iletisim = contactConsent === 'yes';
      if (!dusuk && !iletisim) return null;

      const sorumlu = (await this.repo.yoneticiBul(c.tenantId, c.unitId)) ?? anket.ownerId;
      const autoKind: 'low_score' | 'follow_up' = dusuk ? 'low_score' : 'follow_up';
      const baslik =
        dusuk && iletisim
          ? `Düşük puan + İletişim isteği: ${anket.title}`
          : dusuk
            ? `Düşük puan: ${anket.title}`
            : `Müşteri iletişim istiyor: ${anket.title}`;

      const satirlar: string[] = [];
      if (dusukler.length) {
        const ozet = dusukler
          .slice(0, 5)
          .map((d) => {
            const ad = etiketler?.get(d.key) ?? d.key;
            const olcek = d.type === 'nps' ? `${d.raw}/10` : `${d.raw}/5${d.reverse ? ' (ters)' : ''}`;
            return `• ${ad}: ${olcek}`;
          })
          .join('\n');
        satirlar.push(`Eşik altı puanlar (< ${ayar.threshold}/10):\n${ozet}`);
      }
      if (contactConsent === 'yes') satirlar.push('İletişim isteği: Evet (müşteri aranmak istiyor)');
      else if (contactConsent === 'no') satirlar.push('İletişim isteği: Hayır (müşteri aranmak istemiyor)');

      const id = await this.repo.aksiyonAcOtomatik({
        tenantId: c.tenantId,
        ownerId: sorumlu,
        title: baslik,
        description: satirlar.length ? satirlar.join('\n\n') : null,
        unitId: c.unitId,
        waveId: c.waveId,
        surveyId: c.surveyId,
        autoKind,
        invitationId: c.invitationId,
        lineage: null,
        baseline: null,
        contactConsent,
      });
      if (id) {
        await this.portal.kuyrugaAl(c.tenantId, id);
        this.bildirim.atandi({ actionId: id, ownerId: sorumlu, atayan: 'Otomatik', baslik, sonTarih: null });
      }
      return null;
    } catch (e) {
      const hata = `Otomatik aksiyon açılamadı: ${(e as Error).message}`;
      this.log.warn(hata);
      return hata;
    }
  }

  /** Yönlendirmeyi çözer; hedef kullanıcı bulunamazsa sıradaki uyan satıra geçer (varsayılan en sonda). */
  private async sorumluBul(
    c: TetikBaglami,
    yollar: readonly YolSatiri[],
    alanlar: Record<string, unknown>,
  ): Promise<string | null> {
    const birimler = yollar.flatMap((y) => [y.match.kind === 'unit' ? y.match.unitId : undefined]).filter((x): x is string => !!x);
    const baglam: YolBaglami = {
      attributes: alanlar,
      respondentUnitPath: c.unitPath || null,
      unitPaths: await this.repo.birimYollari(c.tenantId, birimler),
    };
    let kalan = [...yollar];
    while (kalan.length) {
      const y = yolCoz(kalan, baglam);
      if (!y) return null;
      const u = await this.hedef(c, y, alanlar);
      if (u) return u;
      kalan = kalan.filter((x) => x.position > y.position);
    }
    return null;
  }

  private async hedef(c: TetikBaglami, y: YolSatiri, alanlar: Record<string, unknown>): Promise<string | null> {
    switch (y.targetKind) {
      case 'user':
        return y.targetUserId;
      case 'unit_manager':
        return y.targetUnitId ? this.repo.yoneticiBul(c.tenantId, y.targetUnitId) : null;
      case 'respondent_unit_manager':
        return this.repo.yoneticiBul(c.tenantId, c.unitId);
      case 'field_person': {
        const e = y.targetField ? alanlar[y.targetField] : null;
        return typeof e === 'string' && e ? this.repo.kullaniciEposta(c.tenantId, e) : null;
      }
    }
  }
}
