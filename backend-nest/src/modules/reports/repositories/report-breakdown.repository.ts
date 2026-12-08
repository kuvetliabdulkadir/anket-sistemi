// Karşılaştırma (kırılım) SQL'i (Faz 4 / 4.5). Görünürlük ve kapsam özetle aynı.
// Birim gruplaması cevaptaki yol anlık görüntüsüne göre yapılır (cevap anındaki birim).
import { Inject, Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';
import type { Birim, Puan } from '../lib/breakdown.js';
import {
  cevapGorunurSql,
  gorunurSql,
  type KapsamKosulu,
} from './report-summary.repository.js';

export interface KirilimCevabi {
  responseId: string;
  path: string;
  dealer: string | null;
  personType: string;
  /** parti numarası (isimlide 0): satır parti sınırı için (O13) */
  release: number;
}

const gorunurler = (
  dalgalar: string[],
  k: KapsamKosulu,
): RawBuilder<unknown> => sql`
  r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(k.sinir)}
  AND ${k.tumu ? sql`TRUE` : kapsamSql(k.scope, 'r.unit_path')}`;

@Injectable()
export class ReportBreakdownRepository {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async cevaplar(
    dalgalar: string[],
    k: KapsamKosulu,
  ): Promise<KirilimCevabi[]> {
    const { rows } = await sql<KirilimCevabi>`
      SELECT r.id::text AS "responseId", r.unit_path::text AS path,
             r.dealer_unit_id::text AS dealer, r.person_type AS "personType",
             r.release_no AS release
        FROM resp.responses r WHERE ${gorunurler(dalgalar, k)}
    `.execute(this.db);
    return rows;
  }

  /** Sayısal cevaplar (ölçek, NPS, matris satırı); sıralama ve seçenek hariç. */
  async puanlar(dalgalar: string[], k: KapsamKosulu): Promise<Puan[]> {
    const { rows } = await sql<Puan>`
      SELECT q.lineage_id::text AS lineage, a.response_id::text AS "responseId", a.value_num::float AS num
        FROM resp.answers a
        JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
       WHERE ${gorunurler(dalgalar, k)} AND a.value_num IS NOT NULL AND a.option_id IS NULL
         AND ${cevapGorunurSql(k.cevap)}
    `.execute(this.db);
    return rows;
  }

  /** Kurumun bütün birimleri (pasifler de: eski cevaplar onlara bağlı olabilir). */
  async birimler(tenantId: string): Promise<Birim[]> {
    const { rows } = await sql<Birim>`
      SELECT id::text AS id, name, path::text AS path, parent_id::text AS "parentId"
        FROM org.units WHERE tenant_id = ${tenantId}::bigint ORDER BY path
    `.execute(this.db);
    return rows;
  }

  /** Kişi türü (rol kodu) → ekran adı. */
  async rolAdlari(tenantId: string): Promise<Map<string, string>> {
    const { rows } = await sql<{ code: string; name: string }>`
      SELECT code, name FROM people.roles WHERE tenant_id = ${tenantId}::bigint ORDER BY sort, name
    `.execute(this.db);
    return new Map(rows.map((r) => [r.code, r.name]));
  }
}
