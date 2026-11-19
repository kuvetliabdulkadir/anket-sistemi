// Telefonun açık hâlini gösterme (tasarım 7.6; "en hassas tek işlem").
// 18 Kasım 2026'da people.service.ts'ten ayrıldı; davranış ve günlük kayıtları aynı.
//
// Sıra: izin → 2FA → gerekçe → step-up → kapsam → çözme → günlük. Reddedilen deneme de
// günlüğe yazılır ("kim denedi"); bu yüzden kontrol guard'da değil burada.
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { ApiError } from '../../../common/http/api-error.js';
import { formatPhone, maskPhone } from '../../../common/text/phone.js';
import { squash } from '../../../common/text/text.js';
import type { SessionUser } from '../../auth/repositories/auth.repository.js';
import { PermissionsService } from '../../auth/services/permissions.service.js';
import { STEPUP_PENCERE_MS } from '../../auth/guards/stepup.guard.js';
import type { RevealPhoneDto } from '../dto/reveal-phone.dto.js';
import { PeopleCryptoService } from './people-crypto.service.js';
import { PeopleRepository, type PersonDetailRow } from '../repositories/people.repository.js';
import { peopleErrors } from '../lib/people-shared.js';

/** "Telefonu açık görme" izni (hassas: 2FA + step-up ister). */
const REVEAL = 'people.revealPhone';

@Injectable()
export class PhoneRevealService {
  constructor(
    private readonly repo: PeopleRepository,
    private readonly perms: PermissionsService,
    private readonly crypto: PeopleCryptoService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Telefonun açık hâli. Sistemdeki en hassas tek işlem: numara şifreli duruyor, bu uç
   * onu çözen tek yer.
   *
   * Üç kapı var ve sırası önemli:
   *   1. "Telefonu açık görme" izni  — yoksa denetim günlüğüne REDDEDİLDİ yazılır
   *   2. TOTP kurulu olmak           — hassas izin 2FA olmadan kullanılamaz
   *   3. Son 5 dakikada kod girilmiş olmak (step-up) — oturum 8 saat açık duruyor
   *
   * İzin kontrolü neden guard'da değil: guard isteği handler'a hiç sokmadan reddeder,
   * o zaman "kim denedi" kaydı tutulamaz. KVKK tarafında tam da bunu bilmek gerekiyor,
   * bu yüzden üç kapı da burada ve reddedilen denemeler de yazılıyor. Rotada yalnız
   * "Kişileri yönet" izni aranıyor; hassas izin kuralı (2FA zorunluluğu) burada,
   * PermissionGuard'daki kuralın aynısı olarak tekrarlanıyor.
   */
  async revealPhone(
    user: SessionUser,
    id: string,
    dto: RevealPhoneDto,
    ip: string | null,
  ): Promise<{ phone: string }> {
    const yetki = await this.perms.forUser(user.userId, user.isSuperAdmin);
    const kisi = await this.repo.findById(user.tenantId, id, yetki.scope);
    const gerekce = squash(dto.justification ?? '');

    if (!yetki.permissions.includes(REVEAL)) {
      await this.reddedildi(user, kisi, 'no_permission', ip, gerekce);
      throw new ApiError(HttpStatus.FORBIDDEN, 'FORBIDDEN', { permission: REVEAL });
    }
    if (!user.totpConfirmed) {
      await this.reddedildi(user, kisi, 'no_totp', ip, gerekce);
      throw new ApiError(HttpStatus.FORBIDDEN, 'TOTP_REQUIRED', { permission: REVEAL });
    }
    // Gerekçe zorunlu: kod penceresi 5 dakika açık kalsa da her açma kendi sebebini taşır.
    // Sıra önemli: izin ve 2FA kapıları önce, yoksa yetkisi olmayanın denemesi "gerekçe
    // yazmadı" diye düşer ve "kim denedi" kaydı tutulamazdı.
    if (!gerekce) throw peopleErrors.validation({ justification: 'required' });

    // Step-up istemek bir reddetme değil, "şu an sen misin" sorusu: günlüğe yazılmaz.
    const tazeMi =
      user.stepupAt != null &&
      Date.now() - user.stepupAt.getTime() < STEPUP_PENCERE_MS;
    if (!tazeMi) {
      throw new ApiError(HttpStatus.FORBIDDEN, 'STEPUP_REQUIRED', {
        windowSeconds: String(STEPUP_PENCERE_MS / 1000),
      });
    }

    // Kapsam dışı kişi ve numarası olmayan kişi aynı yanıtı verir: "bulunamadı".
    // Burada bir şey açılmadığı için günlüğe de yazılmaz.
    if (!kisi) throw peopleErrors.notFound();
    const sifreli = await this.repo.phoneEncOf(user.tenantId, kisi.id, yetki.scope);
    if (!sifreli) throw peopleErrors.notFound();

    let acik: string;
    try {
      acik = this.crypto.decryptPhone(sifreli);
    } catch {
      // Anahtar değişmiş ya da kayıt bozuk: numara "yok" sayılır, 500 verilmez.
      throw peopleErrors.notFound();
    }

    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'phoneRevealed',
        subjectType: 'person',
        subjectId: kisi.id,
        // Günlüğe AÇIK numara yazılmaz: denetim kaydı, numaranın ikinci bir kopyası olmaz.
        meta: { phone: maskPhone(kisi.phone_last4) ?? '—', justification: gerekce },
        ip,
      }),
    );

    return { phone: formatPhone(acik) };
  }

  /** Reddedilen "telefonu göster" denemesi. Kişi kapsam dışıysa kimliği yazılmaz. */
  private async reddedildi(
    user: SessionUser,
    kisi: PersonDetailRow | null,
    reason: string,
    ip: string | null,
    justification?: string,
  ): Promise<void> {
    await this.repo.transaction((trx) =>
      this.audit.append(trx, {
        tenantId: user.tenantId,
        actorId: user.userId,
        action: 'phoneRevealed',
        subjectType: 'person',
        subjectId: kisi?.id ?? null,
        // reason = RET sebebi (no_permission/no_totp), justification = kullanıcının
        // yazdığı gerekçe. İkisi ayrı alan; reddedilen denemede gerekçe boş olabilir.
        meta: { result: 'denied', reason, ...(justification ? { justification } : {}) },
        ip,
      }),
    );
  }
}
