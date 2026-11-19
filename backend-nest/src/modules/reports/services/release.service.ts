// Görünür parti dağıtımı (Faz 4 / 4.2, plan K2–K3). Üç yerden çağrılır:
//   - doldurma: cevap gönderilince (fill-submit)
//   - zamanlayıcı: her turda bekleyenler (anket kapanınca hepsi açılır; eski veri de yakalanır)
//   - rapor: okumadan önce (4.3), elle kapatılan anket bir dakika beklemesin
import { Injectable, Logger } from '@nestjs/common';
import {
  ReleaseRepository,
  type DagitimSonucu,
} from '../repositories/release.repository.js';

@Injectable()
export class ReleaseService {
  private readonly log = new Logger('Parti');

  constructor(private readonly repo: ReleaseRepository) {}

  release(anketId: string): Promise<DagitimSonucu> {
    return this.repo.release(anketId);
  }

  /** Anket düzeyinde parti durumu (rapor özetindeki "kaç cevap sonra yenilenir"). */
  durum(anketId: string) {
    return this.repo.durumOku(anketId);
  }

  /**
   * Cevap gönderildikten sonra. Hata cevabı düşürmez: cevap zaten kaydedildi, dağıtımı
   * zamanlayıcı bir sonraki turda tamamlar.
   */
  async afterSubmit(dalgaId: string): Promise<void> {
    try {
      const anket = await this.repo.surveyOfWave(dalgaId);
      if (anket) await this.repo.release(anket);
    } catch (e) {
      this.log.warn(
        `Parti dağıtılamadı (gönderim ${dalgaId}): ${(e as Error).message}`,
      );
    }
  }

  /** Zamanlayıcı turu: bekleyen cevabı olan her anket. Dönen: açılan cevap toplamı. */
  async releasePending(kiraci: string | null = null): Promise<number> {
    let toplam = 0;
    for (const anket of await this.repo.pendingSurveys(kiraci)) {
      toplam += (await this.repo.release(anket)).acilan;
    }
    return toplam;
  }
}
