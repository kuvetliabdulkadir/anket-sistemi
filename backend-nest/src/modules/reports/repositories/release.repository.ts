// Görünür parti dağıtımının SQL'i (Faz 4 / 4.2, plan K2–K3, göç 043).
// Parti anket düzeyindedir: anketin tüm gönderimlerindeki anonim cevaplar birlikte sayılır.
// Anket satırı kilitlenir; aynı anda gelen iki cevap aynı partiyi iki kez dağıtamaz.
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { acilacakSayi, raporEsigi } from '../lib/privacy-rules.js';

export interface DagitimSonucu {
  /** Bu çağrıda görünür olan cevap sayısı */
  acilan: number;
  /** Verilen parti numarası (açılan yoksa null) */
  parti: number | null;
}

@Injectable()
export class ReleaseRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** Bekleyen cevabı olan anketler (zamanlayıcı turu için). `kiraci` yalnız testlerde. */
  async pendingSurveys(kiraci: string | null = null): Promise<string[]> {
    const { rows } = await sql<{ id: string }>`
      SELECT DISTINCT w.survey_id::text AS id
        FROM resp.responses r
        JOIN dist.waves w ON w.id = r.wave_id
       WHERE r.release_no IS NULL AND NOT r.is_test
         ${kiraci ? sql`AND r.tenant_id = ${kiraci}::bigint` : sql``}
    `.execute(this.db);
    return rows.map((r) => r.id);
  }

  /** Gönderimin anketi (doldurma yalnız gönderimi biliyor). */
  async surveyOfWave(dalgaId: string): Promise<string | null> {
    const { rows } = await sql<{ id: string }>`
      SELECT survey_id::text AS id FROM dist.waves WHERE id = ${dalgaId}::bigint
    `.execute(this.db);
    return rows[0]?.id ?? null;
  }

  /** Anketin bekleyen cevaplarını eşik + adım kuralına göre görünür yapar. */
  async release(anketId: string): Promise<DagitimSonucu> {
    return this.db.transaction().execute(async (trx) => {
      const anket = await sql<{ state: string }>`
        SELECT state::text AS state FROM survey.surveys WHERE id = ${anketId}::bigint FOR UPDATE
      `.execute(trx);
      if (!anket.rows[0]) return { acilan: 0, parti: null };
      const kapali = ['closed', 'archived'].includes(anket.rows[0].state);

      // İsimli cevap beklemez; doldurma 0 yazıyor, eksik kalan olursa burada tamamlanır.
      await sql`
        UPDATE resp.responses r SET release_no = 0
          FROM dist.waves w
         WHERE w.id = r.wave_id AND w.survey_id = ${anketId}::bigint
           AND r.privacy_mode = 'named' AND r.release_no IS NULL
      `.execute(trx);

      const { n, gorunur, son, esik, adim } = await this.durum(trx, anketId);

      const k = acilacakSayi({ n, gorunur, esik, adim, kapali });
      if (k === 0) return { acilan: 0, parti: null };

      // Hangi bekleyenlerin açılacağı önemsiz (hepsi aynı partiye girer); id rastgele uuid.
      const parti = son + 1;
      const acilan = await sql`
        UPDATE resp.responses SET release_no = ${parti}
         WHERE id IN (
           SELECT r.id FROM resp.responses r
             JOIN dist.waves w ON w.id = r.wave_id
            WHERE w.survey_id = ${anketId}::bigint AND r.privacy_mode = 'anonymous'
              AND NOT r.is_test AND r.release_no IS NULL
            ORDER BY r.id
            LIMIT ${k})
      `.execute(trx);
      return { acilan: Number(acilan.numAffectedRows ?? 0), parti };
    });
  }

  /**
   * Anketin parti durumu: anonim cevap sayısı, görünür, son parti, eşik (başlamış gönderimlerin
   * en büyüğü, K4) ve adım (son yayınlanmış sürümün refreshEvery ayarı; yoksa eşik).
   * Rapor özeti "kaç cevap sonra yenilenir" bilgisini buradan alır.
   */
  async durum(
    db: Database,
    anketId: string,
  ): Promise<{
    n: number;
    gorunur: number;
    son: number;
    esik: number;
    adim: number;
  }> {
    const ayar = await sql<{ esikler: number[]; adim: number | null }>`
      SELECT
        COALESCE((SELECT array_agg(w.min_group::int) FROM dist.waves w
                   WHERE w.survey_id = ${anketId}::bigint AND w.state NOT IN ('draft', 'scheduled')),
                 '{}') AS esikler,
        (SELECT CASE WHEN jsonb_typeof(v.definition->'settings'->'refreshEvery') = 'number'
                     THEN (v.definition->'settings'->>'refreshEvery')::numeric::int END
           FROM survey.versions v
          WHERE v.survey_id = ${anketId}::bigint AND v.definition IS NOT NULL
          ORDER BY v.no DESC LIMIT 1) AS adim
    `.execute(db);
    const esik = raporEsigi(ayar.rows[0]!.esikler);
    const sayim = await sql<{ n: number; gorunur: number; son: number }>`
      SELECT count(*)::int AS n, count(r.release_no)::int AS gorunur,
             COALESCE(max(r.release_no), 0)::int AS son
        FROM resp.responses r
        JOIN dist.waves w ON w.id = r.wave_id
       WHERE w.survey_id = ${anketId}::bigint AND r.privacy_mode = 'anonymous' AND NOT r.is_test
    `.execute(db);
    return { ...sayim.rows[0]!, esik, adim: ayar.rows[0]!.adim ?? esik };
  }

  /** Okuma için (işlem dışı). */
  durumOku(anketId: string) {
    return this.durum(this.db, anketId);
  }
}
