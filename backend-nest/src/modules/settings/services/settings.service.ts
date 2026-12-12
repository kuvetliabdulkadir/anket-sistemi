import { lockPhotoPolicy, photoPolicy, PHOTO_DAYS, PHOTO_QUOTA } from '../photo-policy.js';
// Ayarların iş kuralları. Sözleşme: frontend/packages/api/src/settings.ts
//
// Yetki: Ayarlar yalnız SÜPER ADMİNDE (tasarım 7.9). "Mesaj şablonlarını yönet" izni
// yalnız şablon sekmesini açıyor, o yüzden burada aranmıyor.
//
// Her kaydetme denetim kaydına ÖNCE/SONRA farkıyla yazılır: ayar değişiklikleri
// sonradan "bunu kim ne zaman değiştirdi" diye aranan ilk şeydir.
import { AKSIYON_AYARI } from '../../../common/security/feature-flags.js';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import {
  ESIK_EN_AZ,
  ESIK_TAVANI,
} from '../../../common/security/privacy-limits.js';
import { ApiError } from '../../../common/http/api-error.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import {
  VARSAYILAN_KARSILAMA,
  VARSAYILAN_TESEKKUR,
} from '../../surveys/lib/survey-doc.js';
import type {
  FillScreenDto,
  GeneralDto,
  PhotoSettingsDto,
  RetentionDto,
} from '../dto/settings.dto.js';
import { SettingsRepository } from '../repositories/settings.repository.js';
import {
  DOLDURMA_ANAHTAR,
  DOLDURMA_METNI_EN_UZUN,
  LOGO_KONUMLARI,
  type FillScreenSettings,
  type LogoKonumu,
  SAKLAMA_ANAHTARLARI,
  SAKLAMA_EN_AZ_GUN,
  SAKLAMA_EN_FAZLA_GUN,
  SAKLAMA_LOG_EN_AZ_GUN,
  SAKLAMA_YIL_EN_AZ,
  SAKLAMA_VARSAYILAN,
  type GeneralSettings,
  type RetentionKind,
  type RetentionSettings,
  type UpcomingPurge,
} from '../settings.types.js';

/** Genel sekmesinin anahtarları ve varsayılanları. */
const GENEL_VARSAYILAN: GeneralSettings = {
  companyName: '',
  logo: null,
  logoDark: null,
  language: 'tr',
  timezone: 'Europe/Istanbul',
  thresholdFloor: 5,
  supportContact: '',
  actionsEnabled: true,
};

const GENEL_ANAHTAR: Record<keyof GeneralSettings, string> = {
  companyName: 'general.company_name',
  logo: 'general.logo',
  logoDark: 'general.logo_dark',
  language: 'general.language',
  timezone: 'general.timezone',
  thresholdFloor: 'privacy.min_group_floor',
  supportContact: 'general.support_contact',
  actionsEnabled: AKSIYON_AYARI,
};

const settingsErrors = {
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
    return this.genelOku(user.tenantId);
  }

  async saveGeneral(
    user: SessionUser,
    dto: GeneralDto,
    ip: string | null,
  ): Promise<GeneralSettings> {
    const eski = await this.genelOku(user.tenantId);
    const yeni: GeneralSettings = {
      companyName: squash(dto.companyName),
      logo: dto.logo ?? null,
      // Alan gönderilmezse koyu logo silinmesin
      logoDark:
        dto.logoDark === undefined ? eski.logoDark : (dto.logoDark ?? null),
      language: dto.language,
      timezone: squash(dto.timezone) || GENEL_VARSAYILAN.timezone,
      thresholdFloor: dto.thresholdFloor,
      supportContact: squash(dto.supportContact),
      actionsEnabled: dto.actionsEnabled ?? eski.actionsEnabled,
    };

    // Eşik alt sınırı rapor gizliliğini belirliyor: en az 5 (common/security/privacy-limits.ts).
    if (yeni.thresholdFloor < ESIK_EN_AZ || yeni.thresholdFloor > ESIK_TAVANI) {
      throw settingsErrors.validation({ thresholdFloor: 'range' });
    }

    await this.repo.transaction(async (trx) => {
      await this.repo.set(trx, user.tenantId, {
        [GENEL_ANAHTAR.companyName]: yeni.companyName,
        [GENEL_ANAHTAR.logo]: yeni.logo,
        [GENEL_ANAHTAR.logoDark]: yeni.logoDark,
        [GENEL_ANAHTAR.language]: yeni.language,
        [GENEL_ANAHTAR.timezone]: yeni.timezone,
        [GENEL_ANAHTAR.thresholdFloor]: yeni.thresholdFloor,
        [GENEL_ANAHTAR.supportContact]: yeni.supportContact,
        [GENEL_ANAHTAR.actionsEnabled]: yeni.actionsEnabled,
      });

      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.general',
        subjectType: 'setting',
        subjectId: 'general',
        // Logo data: URL olabildiği için değeri değil "değişti mi" yazılır.
        meta: { diff: this.fark(eski, yeni, ['logo', 'logoDark']) },
        ip,
      });
    });

    return yeni;
  }

  // --- Doldurma ekranı ---

  async fillScreen(user: SessionUser): Promise<FillScreenSettings> {
    return this.doldurmaOku(user.tenantId);
  }

  async saveFillScreen(
    user: SessionUser,
    dto: FillScreenDto,
    ip: string | null,
  ): Promise<FillScreenSettings> {
    const yeni: FillScreenSettings = {
      welcome: dto.welcome.trim(),
      thanks: dto.thanks.trim(),
      logoPosition: dto.logoPosition,
    };
    // Boş metin olmaz: yeni anket karşılamasız/teşekkürsüz açılmasın.
    const hatalar: Record<string, string> = {};
    for (const k of ['welcome', 'thanks'] as const) {
      if (!yeni[k] || yeni[k].length > DOLDURMA_METNI_EN_UZUN)
        hatalar[k] = 'length';
    }
    if (Object.keys(hatalar).length) throw settingsErrors.validation(hatalar);

    const eski = await this.doldurmaOku(user.tenantId);
    await this.repo.transaction(async (trx) => {
      await this.repo.set(trx, user.tenantId, {
        [DOLDURMA_ANAHTAR.welcome]: yeni.welcome,
        [DOLDURMA_ANAHTAR.thanks]: yeni.thanks,
        [DOLDURMA_ANAHTAR.logoPosition]: yeni.logoPosition,
      });
      await this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'setting.fill',
        subjectType: 'setting',
        subjectId: 'fill',
        meta: { diff: this.fark(eski, yeni) },
        ip,
      });
    });
    return yeni;
  }

  // --- Saklama ---

  photos(user: SessionUser) {
    return this.repo.photos(user.tenantId);
  }

  async savePhotos(user: SessionUser, dto: PhotoSettingsDto, ip: string | null) {
    const tenant = user.tenantId;
    return this.repo.transaction(async trx => {
      await lockPhotoPolicy(trx, tenant);
      const previous = await photoPolicy(trx, tenant);
      await this.repo.set(trx, tenant, {
        [PHOTO_QUOTA]: dto.quotaMiB,
        [PHOTO_DAYS]: dto.retentionDays,
      });
      const saved = { ...previous, quotaMiB: dto.quotaMiB, retentionDays: dto.retentionDays };
      await this.audit.append(trx, {
        tenantId: tenant, actorId: user.userId, action: 'setting.retention',
        subjectType: 'setting', subjectId: 'photos', meta: { diff: this.fark(previous, saved) }, ip,
      });
      return saved;
    });
  }

  async retention(user: SessionUser): Promise<RetentionSettings> {
    return this.saklamaOku(user.tenantId);
  }

  async saveRetention(
    user: SessionUser,
    dto: RetentionDto,
    ip: string | null,
  ): Promise<RetentionSettings> {
    const eski = await this.saklamaOku(user.tenantId);
    const yeni = {} as RetentionSettings;

    for (const tur of Object.keys(SAKLAMA_ANAHTARLARI) as RetentionKind[]) {
      const gun = dto[tur];
      const enAz = SAKLAMA_YIL_EN_AZ.includes(tur)
        ? SAKLAMA_LOG_EN_AZ_GUN
        : SAKLAMA_EN_AZ_GUN;
      if (gun !== 0 && (gun < enAz || gun > SAKLAMA_EN_FAZLA_GUN)) {
        throw settingsErrors.validation({ [tur]: 'range' });
      }
      yeni[tur] = gun;
    }

    await this.repo.transaction(async (trx) => {
      const degerler: Record<string, unknown> = {};
      for (const [tur, anahtarlar] of Object.entries(SAKLAMA_ANAHTARLARI)) {
        // Sözleşme ve şema GÜN; ekran ay/yıl olarak gösterir.
        for (const anahtar of anahtarlar)
          degerler[anahtar] = yeni[tur as RetentionKind];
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
    const gun = await this.saklamaOku(user.tenantId);
    // Gece temizliğiyle aynı kural (settings.repository sureDolanlar: en az 365 gün); önceden kart
    // ham ayarı kullanıp temizliğin hiç yapmayacağı bir tarihi gösterebiliyordu (28 Kasım).
    const rows = await this.repo.upcoming(user.tenantId, {
      people: gun.people === 0 ? null : Math.max(365, gun.people),
      users: gun.users === 0 ? null : Math.max(365, gun.users),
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
      return (
        v === undefined || v === null ? GENEL_VARSAYILAN[k] : v
      ) as GeneralSettings[K];
    };

    return {
      companyName: al('companyName'),
      // Logo hiç kaydedilmemişse null; boş metin de null sayılır.
      logo: al('logo') || null,
      logoDark: al('logoDark') || null,
      language: 'tr', // yalnız Türkçe
      timezone: al('timezone'),
      thresholdFloor:
        Number(al('thresholdFloor')) || GENEL_VARSAYILAN.thresholdFloor,
      supportContact: al('supportContact'),
      actionsEnabled: al('actionsEnabled') !== false,
    };
  }

  /** Kaydedilmemiş alan varsayılana düşer (anket belgesinin varsayılan metinleri). */
  private async doldurmaOku(tenantId: string): Promise<FillScreenSettings> {
    const h = await this.repo.get(tenantId, Object.values(DOLDURMA_ANAHTAR));
    const metin = (k: keyof FillScreenSettings, v: string) => {
      const x = h.get(DOLDURMA_ANAHTAR[k]);
      return typeof x === 'string' && x.trim() ? x : v;
    };
    const konum = h.get(DOLDURMA_ANAHTAR.logoPosition);
    return {
      welcome: metin('welcome', VARSAYILAN_KARSILAMA),
      thanks: metin('thanks', VARSAYILAN_TESEKKUR),
      logoPosition: LOGO_KONUMLARI.includes(konum as LogoKonumu)
        ? (konum as LogoKonumu)
        : 'left',
    };
  }

  private async saklamaOku(tenantId: string): Promise<RetentionSettings> {
    const anahtarlar = Object.values(SAKLAMA_ANAHTARLARI).flat();
    const harita = await this.repo.get(tenantId, anahtarlar);
    const cikti = {} as RetentionSettings;

    for (const [tur, liste] of Object.entries(SAKLAMA_ANAHTARLARI)) {
      // Bir tür birden fazla anahtarı sürüyor; ilk dolu olan okunur.
      const gun = liste
        .map((k) => harita.get(k))
        .filter((v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''))
        .map(Number)
        .find((n) => Number.isFinite(n) && n >= 0);
      cikti[tur as RetentionKind] =
        gun ?? SAKLAMA_VARSAYILAN[tur as RetentionKind];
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
          ? {
              field: alan,
              before: a ? 'dolu' : 'boş',
              after: b ? 'dolu' : 'boş',
            }
          : { field: alan, before: String(a ?? ''), after: String(b ?? '') },
      );
    }
    return satirlar;
  }
}
