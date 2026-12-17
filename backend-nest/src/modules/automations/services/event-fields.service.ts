// Olay alanı kayıt defteri (göç 061): listele, ekle, düzenle, sil. Yönetim yalnız süper yönetici.
// Hatalar: 403, 404, 409 (ad çakışması), 422 {label}|{kind}|{choices}|{fields:'limit'}.
// Silmek eski olaylardaki değerleri silmez; yalnız alan listeden kalkar.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { fold, squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  ALAN_ADI_EN_FAZLA,
  ALAN_SINIRI,
  ALAN_TURLERI,
  alanDegeri,
  SECENEK_SINIRI,
  yeniAlanKodu,
  type AlanTuru,
} from '../lib/event-fields.js';
import {
  EventFieldsRepository,
  type AlanSatiri,
} from '../repositories/event-fields.repository.js';

const hata = {
  notFound: () => new ApiError(HttpStatus.NOT_FOUND, 'NOT_FOUND'),
  conflict: () => new ApiError(HttpStatus.CONFLICT, 'CONFLICT'),
  validation: (f: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', f),
};

export interface AlanGirdisi {
  label?: unknown;
  kind?: unknown;
  choices?: unknown;
  /** mesajda {değişken} olarak kullanılabilsin mi (varsayılan hayır) */
  inMessages?: unknown;
}

@Injectable()
export class EventFieldsService {
  constructor(
    private readonly repo: EventFieldsRepository,
    private readonly audit: AuditService,
  ) {}

  /** Kurumun alanları (içe aktarma ve ekranlar için; yetki denetimi çağıranda). */
  tanimlar(tenantId: string): Promise<AlanSatiri[]> {
    return this.repo.list(tenantId);
  }

  async discover(user: SessionUser, rows: Record<string, unknown>[], ip: string | null, enabled: boolean) {
    let fields = await this.tanimlar(user.tenantId);
    if (!enabled) return fields;
    const candidates = new Map<string, { label: string; numeric: boolean }>();
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      for (const [raw, value] of Object.entries(row)) {
        const label = squash(raw);
        if (!label || label.length > ALAN_ADI_EN_FAZLA || /^f_[a-f0-9]{10}$/.test(label)
          || !['string', 'number', 'boolean'].includes(typeof value) || !String(value).trim()) continue;
        const key = fold(label);
        if (fields.some(f => f.code === raw || f.name_key === key)) continue;
        const prev = candidates.get(key);
        candidates.set(key, { label: prev?.label ?? label, numeric: (prev?.numeric ?? true) && typeof value === 'number' });
      }
    }
    for (const { label, numeric } of candidates.values()) {
      if (fields.length >= ALAN_SINIRI) break;
      try {
        await this.create(user, { label, kind: numeric ? 'number' : 'text', inMessages: false }, ip);
      } catch (error) {
        if (!(error instanceof ApiError) || error.getStatus() !== 409) throw error;
      }
      fields = await this.tanimlar(user.tenantId);
    }
    return fields;
  }

  async list(user: SessionUser) {
    const [alanlar, kullanim] = await Promise.all([
      this.repo.list(user.tenantId),
      this.repo.usage(user.tenantId),
    ]);
    return alanlar.map((a) => ({
      id: a.id,
      code: a.code,
      label: a.label,
      kind: a.kind,
      choices: a.choices,
      inMessages: a.in_messages,
      eventCount: kullanim.get(a.code) ?? 0,
      createdAt: a.created_at.toISOString(),
    }));
  }

  private temizAd(ham: unknown): string {
    const ad = squash(typeof ham === 'string' ? ham : '');
    if (!ad) throw hata.validation({ label: 'required' });
    if (ad.length > ALAN_ADI_EN_FAZLA)
      throw hata.validation({ label: 'tooLong' });
    return ad;
  }

  /** Seçenekler: boşlukları sadeleştirir, tekilleştirir; seçimli alanda en az 2, en çok 30. */
  private temizSecenekler(kind: AlanTuru, ham: unknown): string[] {
    if (kind !== 'choice') return [];
    const liste = Array.isArray(ham) ? ham : [];
    const gorulen = new Set<string>();
    const sonuc: string[] = [];
    for (const x of liste) {
      const s = squash(typeof x === 'string' ? x : '').slice(0, 60);
      if (s && !gorulen.has(fold(s))) {
        gorulen.add(fold(s));
        sonuc.push(s);
      }
    }
    if (sonuc.length < 2 || sonuc.length > SECENEK_SINIRI)
      throw hata.validation({ choices: 'invalid' });
    return sonuc;
  }

  /** Verilmemişse varsayılan; verilmişse boolean olmalı. */
  private temizBayrak(ham: unknown, varsayilan: boolean): boolean {
    if (ham === undefined) return varsayilan;
    if (typeof ham !== 'boolean') throw hata.validation({ inMessages: 'invalid' });
    return ham;
  }

  async create(user: SessionUser, b: AlanGirdisi, ip: string | null) {
    const ad = this.temizAd(b.label);
    const inMessages = this.temizBayrak(b.inMessages, false);
    const kind = b.kind as AlanTuru;
    if (!ALAN_TURLERI.includes(kind)) throw hata.validation({ kind: 'invalid' });
    const secenekler = this.temizSecenekler(kind, b.choices);
    const key = fold(ad);
    if ((await this.repo.list(user.tenantId)).length >= ALAN_SINIRI)
      throw hata.validation({ fields: 'limit' });
    if (await this.repo.keyTaken(user.tenantId, key, null))
      throw hata.conflict();
    return this.repo.transaction(async (trx) => {
      const a = await this.repo.insert(trx, {
        tenantId: user.tenantId,
        code: yeniAlanKodu(),
        label: ad,
        key,
        kind,
        choices: secenekler,
        inMessages,
        userId: user.userId,
      });
      if (!a) throw hata.conflict();
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'event_field.create',
        subjectType: 'event_field',
        subjectId: a.id,
        meta: { code: a.code, label: ad, kind, inMessages },
        ip,
      });
      return {
        id: a.id,
        code: a.code,
        label: ad,
        kind,
        choices: secenekler,
        inMessages,
      };
    });
  }

  /** Ad (ve seçimli alanda seçenekler) değişir; tür ve kod sabit. */
  async update(user: SessionUser, id: string, b: AlanGirdisi, ip: string | null) {
    if (!/^\d{1,18}$/.test(id)) throw hata.notFound();
    const a = await this.repo.one(user.tenantId, id);
    if (!a) throw hata.notFound();
    const ad = this.temizAd(b.label ?? a.label);
    const secenekler =
      a.kind === 'choice'
        ? this.temizSecenekler('choice', b.choices ?? a.choices)
        : [];
    const inMessages = this.temizBayrak(b.inMessages, a.in_messages);
    const key = fold(ad);
    if (await this.repo.keyTaken(user.tenantId, key, id)) throw hata.conflict();
    await this.repo.transaction(async (trx) => {
      await this.repo.update(trx, user.tenantId, id, ad, key, secenekler, inMessages);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'event_field.update',
        subjectType: 'event_field',
        subjectId: id,
        meta: { code: a.code, from: a.label, to: ad, inMessages },
        ip,
      });
    });
    return {
      id,
      code: a.code,
      label: ad,
      kind: a.kind,
      choices: secenekler,
      inMessages,
    };
  }

  async remove(user: SessionUser, id: string, ip: string | null) {
    if (!/^\d{1,18}$/.test(id)) throw hata.notFound();
    const a = await this.repo.one(user.tenantId, id);
    if (!a) throw hata.notFound();
    await this.repo.transaction(async (trx) => {
      await this.repo.remove(trx, user.tenantId, id);
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'event_field.delete',
        subjectType: 'event_field',
        subjectId: id,
        meta: { code: a.code, label: a.label },
        ip,
      });
    });
  }

  /**
   * Satırdaki ham değerleri (kod → değer) tanımlı alanlara göre denetler.
   * Dönüş: temiz attributes ve geçersiz alan kodları (geçersiz değer atlanır, olay yine açılır).
   */
  dogrula(
    alanlar: readonly AlanSatiri[],
    ham: Record<string, unknown> | undefined,
  ): { attributes: Record<string, string | number>; bad: string[] } {
    const attributes: Record<string, string | number> = {};
    const bad: string[] = [];
    for (const [kod, deger] of Object.entries(ham ?? {})) {
      const a = alanlar.find((x) => x.code === kod) ?? alanlar.find(x => x.name_key === fold(squash(kod)));
      if (!a) {
        bad.push(kod);
        continue;
      }
      const v = alanDegeri(a.kind, a.choices, deger);
      if (v === undefined) bad.push(kod);
      else if (v !== null) attributes[a.code] = v;
    }
    return { attributes, bad };
  }
}
