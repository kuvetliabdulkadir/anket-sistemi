// POST /api/groups ve PUT /api/groups/:id gövdesi.
// Karşılığı: frontend/packages/api/src/groups.ts (GroupBody).
//
// Doğrulama borusu "DTO'da olmayan alan gelirse reddet" ayarında (main.ts), bu yüzden
// kuralın alanları da ayrı bir sınıfla tanımlanıyor; düz bir nesne olarak bırakılırsa
// içindeki alanlar hiç denetlenmez.
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export const GROUP_KINDS = ['static', 'dynamic'] as const;
export const RULE_FIELDS = ['unit', 'type', 'source'] as const;
export const RULE_OPS = ['under', 'eq', 'neq'] as const;

/** Tek bir kural koşulu: [Birim] [şunun altında] [Üretim Tesisi]. */
export class GroupRuleDto {
  @IsIn(RULE_FIELDS)
  field!: (typeof RULE_FIELDS)[number];

  @IsIn(RULE_OPS)
  op!: (typeof RULE_OPS)[number];

  /** unit alanında birim kimliği, type/source alanında enum değeri. */
  @IsString()
  @MaxLength(50)
  value!: string;
}

export class GroupBodyDto {
  @IsString()
  @MaxLength(100)
  name!: string;

  /** Zorunlu değil; boş metin de geçerli. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  /** Yalnız EKLEMEDE kullanılır; düzenlemede grubun türü değişmez. */
  @IsIn(GROUP_KINDS)
  kind!: (typeof GROUP_KINDS)[number];

  /**
   * Dinamik grupta koşullar. Üst sınır 10: bundan fazlası ekranda okunamaz hâle gelir
   * ve her koşul sorguya bir alt sorgu daha ekler.
   */
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => GroupRuleDto)
  rules!: GroupRuleDto[];

  /**
   * Statik grupta üyeler. Üst sınır 5000: tek istekte daha fazlasını yazmak
   * veritabanını uzun süre kilitli tutardı (Kişiler'deki toplu işlem sınırıyla aynı mantık).
   */
  @IsArray()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  memberIds!: string[];

  /**
   * Satır sürümü (yalnız DÜZENLEMEDE). Gönderilirse ve kayıt bu arada değişmişse
   * 409 GROUP_VERSION döner; gönderilmezse denetim yapılmaz (kişi modülündeki kural
   * ile aynı). Değer GroupDetail.version'dan gelir.
   */
  @IsOptional()
  @IsInt()
  version?: number;
}
