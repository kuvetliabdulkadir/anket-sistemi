// Ayarların iş kuralları. Sözleşme: frontend/packages/api/src/settings.ts
//
// Yetki: Ayarlar yalnız SÜPER ADMİNDE (tasarım 7.9). "Mesaj şablonlarını yönet" izni
// yalnız şablon sekmesini açıyor, o yüzden burada aranmıyor.
//
// Her kaydetme denetim kaydına ÖNCE/SONRA farkıyla yazılır: ayar değişiklikleri
// sonradan "bunu kim ne zaman değiştirdi" diye aranan ilk şeydir.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import { ApiError } from '../../common/api-error.js';
import { squash } from '../../common/text.js';
import type { SessionUser } from '../auth/auth.repository.js';
import type { GeneralDto, RetentionDto } from './dto/settings.dto.js';
import { SettingsRepository } from './settings.repository.js';
import {
  SAKLAMA_ANAHTARLARI,
  SAKLAMA_EN_AZ_YIL,
  SAKLAMA_EN_FAZLA_YIL,
  SAKLAMA_VARSAYILAN,
  type GeneralSettings,
  type RetentionKind,
  type RetentionSettings,
  type UpcomingPurge,
} from './settings.types.js';

/** Genel sekmesinin anahtarları ve varsayılanları. */
const GENEL_VARSAYILAN: GeneralSettings = {
  companyName: '',
  logo: null,
  language: 'tr',
  timezone: 'Europe/Istanbul',
  thresholdFloor: 5,
  supportContact: '',
};

const GENEL_ANAHTAR: Record<keyof GeneralSettings, string> = {
  companyName: 'general.company_name',
  logo: 'general.logo',
  language: 'general.language',
  timezone: 'general.timezone',
  thresholdFloor: 'privacy.min_group_floor',
  supportContact: 'general.support_contact',
};

const settingsErrors = {
  forbidden: () => new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN'),
  validation: (fields: Record<string, string>) =>
    new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, 'VALIDATION', fields),
};

@Injectable()
export class SettingsService {
  constructor(
    private readonly repo: SettingsRepository,
    private readonly audit: AuditService,
  ) {}

  // --- Genel ---

  async general(user: SessionUser): Promise<GeneralSettings> {
    this.yetki(user);
    return this.genelOku(user.tenantId);
  }

  async saveGeneral(
    user: SessionUser,
    dto: GeneralDto,
    ip: string | null,
  ): Promise<GeneralSettings> {
    this.yetki(user);

    const eski = await this.genelOku(user.tenantId);
    const yeni: GeneralSettings = {
      companyName: squash(dto.companyName),
      logo: dto.logo ?? null,
      language: dto.language,
      timezone: squash(dto.timezone) || GENEL_VARSAYILAN.timezone,
      thresholdFloor: dto.thresholdFloor,
      supportContact: squash(dto.supportContact),
    };

    // Eşik alt sınırı rapor gizliliğini belirliyor: 3'ün altı ve 10'un üstü yasak.
    if (yeni.thresholdFloor < 3 || yeni.thresholdFloor > 10) {
      throw settingsErrors.validation({ thresholdFloor: 'range' });
    }

    await this.repo.transaction(async (trx) => {
      await this.repo.set(trx, user.tenantId, {
        [GENEL_ANAHTAR.companyName]: yeni.companyName,
        [GENEL_ANAHTAR.logo]: yeni.logo,
        [GENEL_ANAHTAR.language]: yeni.language,
        [GENEL_ANAHTAR.timezone]: yeni.timezone,
        [GENEL_ANAHTAR.thresholdFloor]: yeni.thresholdFloor,
        [GENEL_ANAHTAR.supportContact]: yeni.supportContact,
      });

      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.general',
        subjectType: 'setting',
        subjectId: 'general',
        // Logo data: URL olabildiği için değeri değil "değişti mi" yazılır.
        meta: { diff: this.fark(eski, yeni, ['logo']) },
        ip,
      });
    });

    return yeni;
  }

  // --- Saklama ---

  async retention(user: SessionUser): Promise<RetentionSettings> {
    this.yetki(user);
    return this.saklamaOku(user.tenantId);
  }

  async saveRetention(
    user: SessionUser,
    dto: RetentionDto,
    ip: string | null,
  ): Promise<RetentionSettings> {
    this.yetki(user);

    const eski = await this.saklamaOku(user.tenantId);
    const yeni = {} as RetentionSettings;

    for (const tur of Object.keys(SAKLAMA_ANAHTARLARI) as RetentionKind[]) {
      const yil = dto[tur];
      if (yil < SAKLAMA_EN_AZ_YIL || yil > SAKLAMA_EN_FAZLA_YIL) {
        throw settingsErrors.validation({ [tur]: 'range' });
      }
      yeni[tur] = yil;
    }

    await this.repo.transaction(async (trx) => {
      const degerler: Record<string, unknown> = {};
      for (const [tur, anahtarlar] of Object.entries(SAKLAMA_ANAHTARLARI)) {
        // Ekran YIL soruyor, şema GÜN tutuyor: tek yerde çevrilir.
        for (const anahtar of anahtarlar) degerler[anahtar] = yeni[tur as RetentionKind] * 365;
      }
      await this.repo.set(trx, user.tenantId, degerler);

      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.retention',
        subjectType: 'setting',
        subjectId: 'retention',
        meta: { diff: this.fark(eski, yeni) },
        ip,
      });
    });

    return yeni;
  }

  /** Yaklaşan kalıcı silmeler (silinmeden 30 gün önce uyarı). */
  async upcomingPurges(user: SessionUser): Promise<UpcomingPurge[]> {
    this.yetki(user);
    const yil = await this.saklamaOku(user.tenantId);
    const rows = await this.repo.upcoming(user.tenantId, {
      people: yil.people * 365,
      users: yil.users * 365,
    });

    const etiket: Record<string, string> = {
      people: 'pasif kişi',
      users: 'pasif kullanıcı',
    };

    return rows.map((r) => ({
      kind: r.kind,
      label: `${r.count} ${etiket[r.kind] ?? r.kind}`,
      count: r.count,
      purgeAt: r.purge_at.toISOString(),
    }));
  }

  // --- Yardımcılar ---

  private async genelOku(tenantId: string): Promise<GeneralSettings> {
    const harita = await this.repo.get(tenantId, Object.values(GENEL_ANAHTAR));
    const al = <K extends keyof GeneralSettings>(k: K): GeneralSettings[K] => {
      const v = harita.get(GENEL_ANAHTAR[k]);
      return (v === undefined || v === null ? GENEL_VARSAYILAN[k] : v) as GeneralSettings[K];
    };

    return {
      companyName: al('companyName'),
      // Logo hiç kaydedilmemişse null; boş metin de null sayılır.
      logo: al('logo') || null,
      language: al('language') === 'en' ? 'en' : 'tr',
      timezone: al('timezone'),
      thresholdFloor: Number(al('thresholdFloor')) || GENEL_VARSAYILAN.thresholdFloor,
      supportContact: al('supportContact'),
    };
  }

  private async saklamaOku(tenantId: string): Promise<RetentionSettings> {
    const anahtarlar = Object.values(SAKLAMA_ANAHTARLARI).flat();
    const harita = await this.repo.get(tenantId, anahtarlar);
    const cikti = {} as RetentionSettings;

    for (const [tur, liste] of Object.entries(SAKLAMA_ANAHTARLARI)) {
      // Bir tür birden fazla anahtarı sürüyor; ilk dolu olan okunur.
      const gun = liste.map((k) => Number(harita.get(k))).find((n) => Number.isFinite(n) && n > 0);
      cikti[tur as RetentionKind] = Math.max(
        SAKLAMA_EN_AZ_YIL,
        Math.round((gun ?? SAKLAMA_VARSAYILAN[tur as RetentionKind]) / 365),
      );
    }
    return cikti;
  }

  /** Denetim kaydına yazılan önce/sonra listesi. `gizli` alanların değeri yazılmaz. */
  private fark(
    eski: Record<string, unknown> | object,
    yeni: Record<string, unknown> | object,
    gizli: string[] = [],
  ): { field: string; before: string; after: string }[] {
    const satirlar: { field: string; before: string; after: string }[] = [];
    const a1 = eski as Record<string, unknown>;
    const b1 = yeni as Record<string, unknown>;
    for (const alan of Object.keys(b1)) {
      const a = a1[alan];
      const b = b1[alan];
      if (String(a ?? '') === String(b ?? '')) continue;
      satirlar.push(
        gizli.includes(alan)
          ? { field: alan, before: a ? 'dolu' : 'boş', after: b ? 'dolu' : 'boş' }
          : { field: alan, before: String(a ?? ''), after: String(b ?? '') },
      );
    }
    return satirlar;
  }

  private yetki(user: SessionUser): void {
    if (!user.isSuperAdmin) throw settingsErrors.forbidden();
  }
}
