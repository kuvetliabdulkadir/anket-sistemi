// Saklama süresi dolan kayıtların gece temizliği (24 Kasım). Ayarlar → Saklama'daki süre dolunca
// pasif kişi ve kullanıcılar kimliksizleştirilir: satır kalır (geçmiş cevaplar, loglar bağlı),
// ad "Silinmiş kişi #12" olur, telefon / e-posta / dış kod silinir. Geri alınamaz.
//
// Zamanlayıcı turunda çalışır ama günde bir kez: İstanbul saatiyle 03:00'ten sonra. Kurum başına
// işlem loguna tek satır (kaç kayıt). Anket, cevap ve log saklama süreleri burada UYGULANMAZ.
import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../../../audit/audit.service.js';
import { SettingsRepository } from '../repositories/settings.repository.js';

/** İstanbul'da gün (YYYY-AA-GG) ve saat. */
function istanbul(simdi: Date): { gun: string; saat: number } {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(simdi);
  const al = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return {
    gun: `${al('year')}-${al('month')}-${al('day')}`,
    saat: Number(al('hour')),
  };
}

export const TEMIZLIK_SAATI = 3;

@Injectable()
export class RetentionPurgeService {
  private readonly log = new Logger('Saklama');
  /** Son çalıştığı gün (kurum ya da hepsi için); süreç yeniden başlarsa aynı gün bir kez daha bakar, zararsız. */
  private readonly sonGun = new Map<string, string>();

  constructor(
    private readonly repo: SettingsRepository,
    private readonly audit: AuditService,
  ) {}

  /** Zamanlayıcı adımı. Döner: kimliksizleştirilen kayıt sayısı. */
  async tur(simdi = new Date(), kiraci: string | null = null): Promise<number> {
    const { gun, saat } = istanbul(simdi);
    const anahtar = kiraci ?? '*';
    if (saat < TEMIZLIK_SAATI || this.sonGun.get(anahtar) === gun) return 0;
    this.sonGun.set(anahtar, gun);

    const satirlar = await this.repo.sureDolanlar(simdi, kiraci);
    const kurumlar = new Map<string, { people: string[]; users: string[] }>();
    for (const r of satirlar) {
      const k = kurumlar.get(r.tenantId) ?? { people: [], users: [] };
      k[r.kind].push(r.id);
      kurumlar.set(r.tenantId, k);
    }

    let toplam = 0;
    for (const [tenantId, k] of kurumlar) {
      try {
        await this.repo.transaction(async (trx) => {
          await this.repo.kimliksizlestir(trx, k.people, k.users);
          await this.audit.append(trx, {
            tenantId,
            actorId: null,
            action: 'retention.purge',
            subjectType: 'setting',
            subjectId: 'retention',
            meta: { people: k.people.length, users: k.users.length },
          });
        });
        toplam += k.people.length + k.users.length;
      } catch (e) {
        this.log.error(
          `Kurum ${tenantId} temizlenemedi: ${(e as Error).message}`,
        );
      }
    }
    return toplam;
  }

  /** Testlerde gün belleğini sıfırlamak için. */
  sifirla(): void {
    this.sonGun.clear();
  }
}
