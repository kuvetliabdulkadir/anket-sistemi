// POST /api/people/check, POST /api/people ve PUT /api/people/:id gövdesi.
// Karşılığı: frontend/packages/api/src/people.ts (PersonBody).
//
// SÖZLEŞMEDEN SAPMA (onaylandı): `portalSub` alanı YOK, portal kaldırıldı.
//
// Buradaki kontroller yalnız BİÇİM kontrolü (tip, uzunluk, zorunluluk). Tekrar/çakışma,
// kimlik değişikliği ve kapsam kuralları servis katmanında — veritabanına bakmak gerekiyor.
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PERSON_TYPES } from './people-query.dto.js';

export class PersonBodyDto {
  @IsIn(PERSON_TYPES)
  type!: (typeof PERSON_TYPES)[number];

  /**
   * Kişinin rolleri (people.roles.code). GEÇİŞ: alan isteğe bağlı — gönderilmezse
   * eklemede `[type]` kabul edilir, düzenlemede mevcut roller KORUNUR. Gönderilirse
   * `type` de içinde olmak zorundadır; iki alan aynı kişiyi anlatıyor.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(31, { each: true })
  roles?: string[];

  @IsString()
  @MaxLength(80)
  firstName!: string;

  @IsString()
  @MaxLength(80)
  lastName!: string;

  /** Serbest biçim; sunucu +905xxxxxxxxx'e çevirir. Düzenlemede boş = mevcut numara kalsın. */
  @IsString()
  @MaxLength(32)
  phone!: string;

  /** Boş geçilebilir; doluysa biçimi servis katmanında denetlenir. */
  @IsString()
  @MaxLength(254)
  email!: string;

  /** Sicil no / cari kod. */
  @IsString()
  @MaxLength(60)
  externalRef!: string;

  @IsString()
  unitId!: string;

  @IsBoolean()
  smsOk!: boolean;

  @IsBoolean()
  whatsappOk!: boolean;

  /** Statik grup üyelikleri; tanınmayan kimlikler sessizce atlanır. */
  @IsArray()
  @IsString({ each: true })
  groupIds!: string[];

  /** Aynı anda düzenleme kontrolü (kaydın updated_at değeri). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  version?: string;

  /** Ad/soyad değişikliği ya da "farklı kişi, yeni ekle" gerekçesi. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  /** "Mevcut kaydı güncelle" seçildiyse o kaydın kimliği. */
  @IsOptional()
  @IsString()
  mergeInto?: string;
}
