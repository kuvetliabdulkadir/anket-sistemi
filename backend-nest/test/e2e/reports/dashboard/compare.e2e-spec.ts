// Genel Bakış: gönderim karşılaştırması ve rapor kilidi
import { describe, expect, it } from 'vitest';
import {
  IZLEYICI,
  SAHIP,
  anket,
  govde,
  pool,
  sahipId,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('karsilastirma');

describe('Genel Bakış: gönderim karşılaştırması', () => {
  it('gönderim karşılaştırması: eskiden yeniye; eşik altı anonimde puan yok; isimlide ortalama', async () => {
    const k = await govde(SAHIP, 'compare');
    expect(k.map((x: { surveyTitle: string }) => x.surveyTitle)).toEqual([
      'S2',
      'S1',
    ]);
    expect(k[0]).toMatchObject({
      surveyId: anket.S2,
      sent: 4,
      completed: 2,
      rate: 50,
      score: 4.5,
      lowSample: false,
    });
    // S1 anonim: 2 görünür cevap < eşik 5 → puan verilmez, oran görünür
    expect(k[1]).toMatchObject({
      sent: 6,
      completed: 3,
      rate: 50,
      score: null,
      lowSample: true,
    });
    // Kapsamı A olan izleyici: yalnız A davetleri, S2 yok
    const z = await govde(IZLEYICI, 'compare');
    expect(z).toHaveLength(1);
    expect(z[0]).toMatchObject({ sent: 4, completed: 2, score: null });
    // Dönem uygulanır: gönderim olmayan eski bir aralıkta liste boş
    expect(
      await govde(SAHIP, 'compare?period=custom&from=2020-01-01&to=2020-01-31'),
    ).toEqual([]);
    expect(await govde(SAHIP, 'compare?period=30d')).toHaveLength(2);
  });
});

describe('Genel Bakış — gönderim puanı rapor kilidini delmez', () => {
  it('aynı ankette eşik altı bir gönderim varsa eşik üstü gönderimin puanı da verilmez', async () => {
    // Rapor bu ankette gönderimleri ayırmaz (seçici kapalı); panoda G1 puanı görünseydi
    // "rapor toplamı − G1" farkı tek kişilik G2'nin puanını verirdi
    const birim = (
      await pool.query(
        `SELECT i.unit_id_snap AS id, i.unit_path_snap::text AS yol
           FROM dist.invitations i JOIN dist.waves w ON w.id = i.wave_id
          WHERE w.survey_id = $1 LIMIT 1`,
        [anket.S1],
      )
    ).rows[0];
    const s = (
      await pool.query(
        `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'S4',$2,'live') RETURNING id`,
        [tenantId, sahipId],
      )
    ).rows[0].id as string;
    try {
      const v = (
        await pool.query(
          `INSERT INTO survey.versions (survey_id, no, definition) VALUES ($1,1,$2) RETURNING id`,
          [
            s,
            { settings: { privacy: 'anonymous', threshold: 5 }, sections: [] },
          ],
        )
      ).rows[0].id;
      const soru = (
        await pool.query(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
           VALUES ($1,'p1','scale5','Memnuniyet','{}',1) RETURNING id`,
          [v],
        )
      ).rows[0].id;
      await pool.query(
        `UPDATE survey.versions SET state='published', published_at=now() WHERE id=$1`,
        [v],
      );
      let no = 0;
      const dalga = async (acilis: string, puanlar: number[]) => {
        const w = (
          await pool.query(
            `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, privacy_mode, min_group, state,
                                     opens_at, closes_at, created_by)
             VALUES ($1,$2,$3,'G','anonymous',5,'sending', now() + $4::interval, now() + interval '5 days', $5)
             RETURNING id`,
            [tenantId, s, v, acilis, sahipId],
          )
        ).rows[0].id as string;
        for (const p of puanlar) {
          const kisi = (
            await pool.query(
              `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id) VALUES ($1,'K',$2,$3) RETURNING id`,
              [tenantId, `S4-${++no}`, birim.id],
            )
          ).rows[0].id;
          await pool.query(
            `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap,
                                           person_type_snap, progress_state)
             VALUES ($1,$2,$3,$4,$5::ltree,'employee','completed')`,
            [w, kisi, Buffer.from(`pano-s4-${w}-${no}`), birim.id, birim.yol],
          );
          const cevap = (
            await pool.query(
              `INSERT INTO resp.responses (tenant_id, wave_id, version_id, privacy_mode, person_id, unit_id, unit_path,
                                           person_type, submitted_on, release_no)
               VALUES ($1,$2,$3,'anonymous',$4,$5,$6::ltree,'employee',current_date,1) RETURNING id`,
              [tenantId, w, v, kisi, birim.id, birim.yol],
            )
          ).rows[0].id;
          await pool.query(
            `INSERT INTO resp.answers (response_id, question_id, value_num) VALUES ($1,$2,$3)`,
            [cevap, soru, p],
          );
        }
        return w;
      };
      const g1 = await dalga('-2 hours', [5, 5, 5, 5, 5, 5]);
      const g2 = await dalga('-1 hours', [1]);
      const k = await govde(SAHIP, 'compare');
      expect(k.find((x: { id: string }) => x.id === g1)).toMatchObject({
        completed: 6,
        score: null,
        lowSample: true,
      });
      expect(k.find((x: { id: string }) => x.id === g2)).toMatchObject({
        score: null,
        lowSample: true,
      });
    } finally {
      await pool.query(
        `UPDATE survey.surveys SET deleted_at = now() WHERE id = $1`,
        [s],
      );
    }
  });
});
