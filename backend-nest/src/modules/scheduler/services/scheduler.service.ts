// Zamanlayıcı (Faz 3 / Adım 3.3, plan K1): sunucunun içinde dakikada bir tur.
// Docker/cron gerektirmez. Ek paket yok: Node'un setInterval'i yeterli.
//
// Bir turun sırası:
//   1. Başlama saati gelen planlı gönderimleri başlat (davet SMS'leri kuyruğa girer)
//   2. Son günü geçen gönderimleri kapat (anketin açık gönderimi kalmadıysa anket de biter)
//   2b. Bekleyen anonim cevapları rapora aç (eşik + adım; kapanan ankette hepsi — Faz 4)
//   3. Vadesi gelen hatırlatmaları kuyruğa koy (yalnız isimli)
//   4. Kuyruktaki SMS'leri gönder
//
// Çift çalışma: aynı süreçte üst üste binmez (calisiyor bayrağı); iki ayrı sunucuda çalışsa da
// her adım koşullu UPDATE / satır kilidiyle yapıldığı için aynı iş iki kez olmaz.
// Testlerde (NODE_ENV=test) kendiliğinden BAŞLAMAZ; testler tick()'i doğrudan çağırır.
// Kapatmak için: SCHEDULER_ENABLED=false.
import { ActionNotifyService } from '../../actions/services/action-notify.service.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { RetentionPurgeService } from '../../settings/services/retention-purge.service.js';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { DeliveryReportService } from '../../messaging/services/delivery-report.service.js';
import { MessageWorkerService } from '../../messaging/services/message-worker.service.js';
import { ReleaseService } from '../../reports/services/release.service.js';
import { SchedulerRepository } from '../repositories/scheduler.repository.js';
import { runAsSystem } from '../../../db/tenant-context.js';

/** Tur aralığı. */
const ARALIK_MS = 60_000;
/** Son turdan bu kadar zaman geçtiyse pano "gecikti" der (5 tur kaçmış). */
const GECIKME_MS = 5 * ARALIK_MS;

/** Pano → Sistem kartı: zamanlayıcı çalışıyor mu (bellekte; süreç yeniden başlayınca sıfırlanır). */
export interface ZamanlayiciDurumu {
  state: 'ok' | 'late' | 'error' | 'off' | 'waiting';
  lastRunAt: string | null;
  /** son tur hata verdiyse kısa mesaj */
  lastError: string | null;
}

export interface TurOzeti {
  started: number;
  closed: number;
  /** Raporda görünür olan anonim cevap (parti dağıtımı) */
  released: number;
  reminders: number;
  sent: number;
  failed: number;
  /** iletildi raporu (Faz 5 / 5.5) */
  delivered: number;
  undelivered: number;
  /** aksiyon gecikme + son gün hatırlatma postası (Faz 6 / 6.4, 057) */
  actionMails: number;
  /** tekrarlayan gönderimde açılan / atlanan dönem (Faz 6 / 6.6) */
  periods: number;
  /** zile düşen gönderim bildirimi (tamamlandı / sonuçlar hazır) */
  notifications: number;
  /** saklama süresi dolup kimliksizleştirilen kişi + kullanıcı (günde bir, 03:00 sonrası) */
  purged: number;
}

@Injectable()
export class SchedulerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly log = new Logger('Zamanlayici');
  private zamanlayici?: NodeJS.Timeout;
  private calisiyor = false;
  /** son arka plan turu (zaman + hata); pano okur */
  private son: { at: Date; hata: string | null } | null = null;

  constructor(
    private readonly repo: SchedulerRepository,
    private readonly worker: MessageWorkerService,
    private readonly release: ReleaseService,
    private readonly rapor: DeliveryReportService,
    private readonly aksiyon: ActionNotifyService,
    private readonly zil: NotificationsService,
    private readonly saklama: RetentionPurgeService,
  ) {}

  onApplicationBootstrap(): void {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.SCHEDULER_ENABLED === 'false'
    )
      return;
    this.zamanlayici = setInterval(() => void this.guvenliTur(), ARALIK_MS);
    this.zamanlayici.unref(); // süreç kapanırken beklemesin
    this.log.log('Zamanlayıcı açık: dakikada bir tur');
  }

  /**
   * Bir turu beklemeden başlatır (ör. "hemen gönder"): yanıt beklemez, hata isteği düşürmez.
   * Zamanlayıcı kapalıysa (testler) hiçbir şey yapmaz.
   */
  kick(): void {
    if (this.zamanlayici) void this.guvenliTur();
  }

  /** "Hemen gönder": kurumun başlama saati gelmiş gönderimlerini şimdi başlatır, SMS'i hızlandırır. */
  /** Turun başında çalışan dış adımlar (ör. tekrarlayan gönderim, 6.6). Modül döngüsü olmasın diye
   *  zamanlayıcı onları tanımaz; kendileri açılışta buraya kaydolur. */
  private readonly onAdimlar: ((
    simdi: Date,
    kiraci: string | null,
  ) => Promise<number>)[] = [];

  adimEkle(is: (simdi: Date, kiraci: string | null) => Promise<number>): void {
    this.onAdimlar.push(is);
  }

  async startNow(tenantId: string): Promise<void> {
    await this.repo.startDue(new Date(), tenantId);
    this.kick();
  }

  /** Pano için durum: kapalı / ilk tur bekleniyor / son tur hatalı / gecikti / çalışıyor. */
  durum(simdi = new Date()): ZamanlayiciDurumu {
    const lastRunAt = this.son?.at.toISOString() ?? null;
    const lastError = this.son?.hata ?? null;
    if (!this.zamanlayici) return { state: 'off', lastRunAt, lastError };
    if (!this.son) return { state: 'waiting', lastRunAt, lastError };
    if (simdi.getTime() - this.son.at.getTime() > GECIKME_MS)
      return { state: 'late', lastRunAt, lastError };
    return { state: lastError ? 'error' : 'ok', lastRunAt, lastError };
  }

  onApplicationShutdown(): void {
    if (this.zamanlayici) clearInterval(this.zamanlayici);
  }

  /** Arka plandaki tur: hata süreci düşürmez, günlüğe yazılır; önceki tur sürüyorsa atlanır. */
  private async guvenliTur(): Promise<void> {
    if (this.calisiyor) return;
    this.calisiyor = true;
    try {
      const o = await this.tick();
      if (
        o.started ||
        o.closed ||
        o.released ||
        o.reminders ||
        o.sent ||
        o.failed ||
        o.delivered ||
        o.undelivered ||
        o.actionMails ||
        o.periods
      ) {
        this.log.log(
          `başlayan ${o.started}, biten ${o.closed}, rapora açılan ${o.released}, hatırlatma ${o.reminders}, SMS ${o.sent} (başarısız ${o.failed}), iletildi ${o.delivered} (iletilemedi ${o.undelivered}), aksiyon postası ${o.actionMails}, tekrarlama dönemi ${o.periods}`,
        );
      }
      this.son = { at: new Date(), hata: null };
    } catch (e) {
      this.log.error(`Tur hatası: ${(e as Error).message}`);
      this.son = { at: new Date(), hata: (e as Error).message.slice(0, 200) };
    } finally {
      this.calisiyor = false;
    }
  }

  /** Bir tur. `simdi` ve `kiraci` testler için (saat ileri alınabilir, başka kuruma dokunulmaz). */
  async tick(
    simdi = new Date(),
    kiraci: string | null = null,
  ): Promise<TurOzeti> {
    // Tur kurumlar arası çalışır; istekten tetiklense bile sistem kapsamında.
    return runAsSystem(() => this.tur(simdi, kiraci));
  }

  private async tur(simdi: Date, kiraci: string | null): Promise<TurOzeti> {
    // Önce dış adımlar: tekrarlamanın açtığı dönem gönderimi aynı turda başlasın
    let periods = 0;
    for (const adim of this.onAdimlar) periods += await adim(simdi, kiraci);
    const basla = await this.repo.startDue(simdi, kiraci);
    const kapa = await this.repo.closeExpired(simdi, kiraci);
    // Kapanan ankette adım kuralı kalkar; bekleyen anonim cevaplar raporda görünür olur (Faz 4, K3)
    const released = await this.release.releasePending(kiraci);

    let reminders = 0;
    for (const id of await this.repo.reminderCandidates(simdi, kiraci)) {
      if ((await this.repo.queueReminder(id, simdi)) !== null) reminders++;
    }

    // Kuyruk: bir turda en çok 10 parti (500 SMS); kalanı sonraki tura.
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < 10; i++) {
      const t = await this.worker.processBatch(50, kiraci);
      sent += t.sent;
      failed += t.failed;
      if (t.sent + t.failed + t.retried + t.dropped === 0) break;
    }
    // İletildi raporu: gönderilmiş mesajların sonucu sağlayıcıya sorulur (5.5)
    const rapor = await this.rapor.tur(100, kiraci);
    // Aksiyon postaları: İstanbul 09:00'dan sonra; gecikme sorumlu başına günde bir (6.4),
    // son güne 2 gün kala hatırlatma her son tarih için bir kez (057)
    const actionMails =
      (await this.aksiyon.gecikmeTuru(simdi, kiraci)) +
      (await this.aksiyon.hatirlatmaTuru(simdi, kiraci));
    // Zil: gönderim tamamlandı / sonuçlar hazır (24 Kasım)
    const notifications = await this.zil.gonderimTaramasi(simdi, kiraci);
    // Saklama süresi dolan pasif kişi/kullanıcı: günde bir kez kimliksizleştirilir
    const purged = await this.saklama.tur(simdi, kiraci);
    return {
      purged,
      notifications,
      actionMails,
      periods,
      delivered: rapor.delivered,
      undelivered: rapor.undelivered,
      started: basla.waves,
      closed: kapa.waves,
      released,
      reminders,
      sent,
      failed,
    };
  }
}
