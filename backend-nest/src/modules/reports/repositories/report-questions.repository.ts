// Sorular sekmesinin SQL'i (Faz 4 / 4.4). Kapsam ve görünürlük özetle aynı: yalnız görünür
// (release_no dolu), test olmayan ve kapsamdaki cevaplar.
import { Inject, Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { AuditService } from '../../../audit/audit.service.js';
import { DATABASE } from '../../../db/db.module.js';
import type { Database } from '../../../db/kysely.js';
import { kapsamSql } from '../../auth/lib/scope-sql.js';
import type { SoruSatiri } from '../lib/question-meta.js';
import type { CevapParcasi } from '../lib/question-results.js';
import {
  cevapGorunurSql,
  gorunurSql,
  type KapsamKosulu,
} from './report-summary.repository.js';

const gorunurler = (
  dalgalar: string[],
  k: KapsamKosulu,
): RawBuilder<unknown> => sql`
  r.wave_id = ANY(${dalgalar}::bigint[]) AND NOT r.is_test AND ${gorunurSql(k.sinir)}
  AND ${k.tumu ? sql`TRUE` : kapsamSql(k.scope, 'r.unit_path')}`;

/** Editör kimliği; elle yazılmış eski sorularda yoksa soy kimliği. */
const SORU_KIMLIGI = sql`COALESCE(q.settings->>'id', q.lineage_id::text)`;

@Injectable()
export class ReportQuestionsRepository {
  constructor(@Inject(DATABASE) private readonly db: Database, private readonly audit:AuditService) {}

  async recordDownload(tenantId:string, actorId:string, subjectId:string, question:string, count:number, ip:string|null, photoId?:string) {
    await this.db.transaction().execute(trx=>this.audit.append(trx,{
      tenantId, actorId, subjectId, subjectType:'survey',action:'report.exported',ip,
      meta:photoId ? {format:'webp',photoId,question,count} : {format:'zip',question,count},
    }));
  }

  /** Belge indirmesi denetime yazılır (ad değil kimlik: ad kişisel bilgi taşıyabilir). */
  async recordDocumentDownload(tenantId:string, actorId:string, subjectId:string, question:string, documentId:string, ip:string|null) {
    await this.db.transaction().execute(trx=>this.audit.append(trx,{
      tenantId, actorId, subjectId, subjectType:'survey',action:'report.exported',ip,
      meta:{format:'document',documentId,question,count:1},
    }));
  }

  /** Seçili gönderimlerin sürümlerindeki sorular; seçenek ve matris satırlarıyla. */
  async sorular(dalgalar: string[]): Promise<SoruSatiri[]> {
    const { rows } = await sql<SoruSatiri>`
      SELECT ${SORU_KIMLIGI} AS id, q.lineage_id::text AS lineage, q.version_id::text AS "versionId",
             q.type::text AS type, q.text, sec.title AS section, q.dimension,
             (COALESCE(sec.sort, 0) * 1000 + q.sort)::int AS sort, q.reverse, q.settings,
             COALESCE((SELECT json_agg(json_build_object('value', o.value, 'label', o.label, 'isOther', o.is_other)
                                ORDER BY o.sort) FROM survey.question_options o WHERE o.question_id = q.id), '[]') AS options,
             COALESCE((SELECT json_agg(json_build_object('key', m.row_key, 'label', m.label) ORDER BY m.sort)
                         FROM survey.matrix_rows m WHERE m.question_id = q.id), '[]') AS rows,
             EXISTS (SELECT 1 FROM survey.logic_rules l WHERE l.target_question_id = q.id) AS conditional
        FROM survey.questions q
        LEFT JOIN survey.sections sec ON sec.id = q.section_id
       WHERE q.version_id IN (SELECT DISTINCT version_id FROM dist.waves WHERE id = ANY(${dalgalar}::bigint[]))
    `.execute(this.db);
    return rows;
  }

  /** Sürüm başına görünür cevap sayısı (atlanan hesabı). */
  async surumSayilari(
    dalgalar: string[],
    k: KapsamKosulu,
  ): Promise<Map<string, number>> {
    const { rows } = await sql<{ v: string; n: number }>`
      SELECT r.version_id::text AS v, count(*)::int AS n FROM resp.responses r
       WHERE ${gorunurler(dalgalar, k)} GROUP BY 1
    `.execute(this.db);
    return new Map(rows.map((x) => [x.v, x.n]));
  }

  /**
   * Soru kökü başına cevaplayan sayısı, cevap sınırı (O15) UYGULANMADAN. Yalnız henüz hiçbir cevabı
   * sayılmayan "yetersiz" kartta gösterilir (eşik altı sayı, eski davranış); değer verilmez.
   */
  async cevaplayanlar(
    dalgalar: string[],
    k: KapsamKosulu,
  ): Promise<Map<string, number>> {
    const { rows } = await sql<{ l: string; n: number }>`
      SELECT q.lineage_id::text AS l, count(DISTINCT a.response_id)::int AS n
        FROM resp.answers a JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
       WHERE ${gorunurler(dalgalar, k)} GROUP BY 1
    `.execute(this.db);
    return new Map(rows.map((x) => [x.l, x.n]));
  }

  /** Görünür cevapların soru satırları; seçenek ve matris satırı editör kimliğine çevrilmiş. */
  async parcalar(dalgalar: string[], k: KapsamKosulu): Promise<CevapParcasi[]> {
    const { rows } = await sql<CevapParcasi>`
      SELECT q.lineage_id::text AS lineage, a.response_id::text AS "responseId", o.value AS option,
             m.row_key AS row, a.value_num::float AS num, a.value_date::text AS date
        FROM resp.answers a
        JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
        LEFT JOIN survey.question_options o ON o.id = a.option_id
        LEFT JOIN survey.matrix_rows m ON m.id = a.row_id
       WHERE ${gorunurler(dalgalar, k)} AND ${cevapGorunurSql(k.cevap)}
    `.execute(this.db);
    return rows;
  }

  /**
   * Bir sorunun cevaplayan sayısı ve "Diğer" metinleri (maskeli). Sıra veritabanından gelmez;
   * servis alfabetik dizer (cevap zamanı belli olmasın).
   */
  async photos(dalgalar: string[], k: KapsamKosulu, key: string, threshold: number, id?: string, small = false) {
    const content = !id ? sql`NULL` : small ? sql`p.thumb` : sql`p.image`;
    const {rows} = await sql<{id:string; data:Buffer}>`
      WITH visible AS (
        SELECT p.id, a.response_id FROM resp.photos p
        JOIN resp.answers a USING(response_id,question_id)
        JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
        WHERE ${SORU_KIMLIGI} = ${key} AND ${gorunurler(dalgalar,k)} AND ${cevapGorunurSql(k.cevap)}
      )
      SELECT p.id, ${content} AS data FROM visible v JOIN resp.photos p ON p.id = v.id
      WHERE (SELECT count(DISTINCT response_id) FROM visible) >= ${threshold}
        AND p.kind = 'photo'
        AND ${id ? sql`p.id::text = ${id}` : sql`TRUE`}
      ORDER BY p.id
    `.execute(this.db);
    return rows;
  }

  /**
   * Sorudaki belgeler (fotoğrafla aynı görünürlük ve eşik kuralı). id + withData verilirse içerik de gelir.
   * Eşik: dosya yükleyen (fotoğraf ya da belge) tekil cevaplayan sayısı.
   */
  async documents(dalgalar: string[], k: KapsamKosulu, key: string, threshold: number, id?: string, withData = false) {
    const {rows} = await sql<{id:string; name:string; mime:string; size:number; data:Buffer|null}>`
      WITH visible AS (
        SELECT p.id, a.response_id FROM resp.photos p
        JOIN resp.answers a USING(response_id,question_id)
        JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
        WHERE ${SORU_KIMLIGI} = ${key} AND ${gorunurler(dalgalar,k)} AND ${cevapGorunurSql(k.cevap)}
      )
      SELECT p.id, p.name, p.mime, octet_length(p.image)::int AS size,
        ${id && withData ? sql`p.image` : sql`NULL`} AS data
      FROM visible v JOIN resp.photos p ON p.id = v.id
      WHERE (SELECT count(DISTINCT response_id) FROM visible) >= ${threshold}
        AND p.kind = 'document'
        AND ${id ? sql`p.id::text = ${id}` : sql`TRUE`}
      ORDER BY p.name, p.id
    `.execute(this.db);
    return rows;
  }

  async diger(
    dalgalar: string[],
    k: KapsamKosulu,
    soruId: string,
  ): Promise<{ cevaplayan: number; metinler: string[] }> {
    const soru = sql`q.version_id IN (SELECT DISTINCT version_id FROM dist.waves WHERE id = ANY(${dalgalar}::bigint[]))
                     AND ${SORU_KIMLIGI} = ${soruId}`;
    const sayi = await sql<{ n: number }>`
      SELECT count(DISTINCT a.response_id)::int AS n
        FROM resp.answers a JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
       WHERE ${soru} AND ${gorunurler(dalgalar, k)} AND ${cevapGorunurSql(k.cevap)}
    `.execute(this.db);
    const metin = await sql<{ t: string }>`
      SELECT c.text_masked AS t
        FROM resp.answers a JOIN resp.responses r ON r.id = a.response_id
        JOIN survey.questions q ON q.id = a.question_id
        JOIN survey.question_options o ON o.id = a.option_id AND o.is_other
        JOIN resp.comments c ON c.id = a.comment_id
       WHERE ${soru} AND ${gorunurler(dalgalar, k)} AND ${cevapGorunurSql(k.cevap)}
    `.execute(this.db);
    return {
      cevaplayan: sayi.rows[0]?.n ?? 0,
      metinler: metin.rows.map((x) => x.t),
    };
  }
}
