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
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { ROL_KODU } from './people-query.dto.js';

export class PersonBodyDto {
  /**
   * ESKİ alan, geriye uyum için duruyor: `roles` yoksa "bu rol kişide olsun" demektir
   * (eklemede tek rol, düzenlemede mevcutlara eklenir). Yeni çağrılar `roles` göndermeli.
   */
  @IsOptional()
  @IsString()
  @Matches(ROL_KODU)
  type?: string;

  /**
   * Kişinin rolleri (people.roles.code). Gönderilmezse ve `type` de yoksa eklemede
   * `422 roles: required`, düzenlemede mevcut roller KORUNUR.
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

  /** E-postayla anket daveti (çok kanallı 7. adım). Gönderilmezse eklemede açık, düzenlemede korunur. */
  @IsOptional()
  @IsBoolean()
  emailOk?: boolean;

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
