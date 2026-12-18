// Doldurma gönderimi: cevap kaydı, yorumda isim gizleme, tekrar gönderim, işlem logu.

import { describe, expect, it } from 'vitest';
import {
  ac,
  anket2,
  birimId,
  cihazCerezi,
  davet,
  gonder,
  gonderAnketiniKur,
  ortamiKur,
  pool,
  q,
  sunucu,
  surum2,
  tenantId,
} from './ortam.js';

ortamiKur('submit');
gonderAnketiniKur();

describe('gönderim ve yorumda isim gizleme', () => {
  it('Türkçe ondalık sayı kaydedilir; sınır dışı sayı gönderimi tamamlamaz', async () => {
    let version = await q(
      'SELECT id FROM survey.versions WHERE survey_id=$1 AND no=3',
      [anket2],
    );
    if (!version) {
      version = await q(
        'INSERT INTO survey.versions(survey_id,no) VALUES ($1,3) RETURNING id',
        [anket2],
      );
      await q(
        'INSERT INTO survey.questions(version_id,key,type,text,settings,sort) VALUES ($1,$2,$3,$4,$5,1)',
        [
          version.id,
          'Q1',
          'number',
          'Miktar',
          JSON.stringify({ id: 'amount' }),
        ],
      );
      const definition = {
        sections: [
          {
            id: 's',
            questions: [
              { id: 'amount', type: 'number', decimals: true, required: true },
            ],
          },
        ],
      };
      await q(
        "UPDATE survey.versions SET state='published',published_at=now(),definition=$2 WHERE id=$1",
        [version.id, JSON.stringify(definition)],
      );
    }
    const question = await q(
      'SELECT id FROM survey.questions WHERE version_id=$1',
      [version.id],
    );
    const d = await davet({ anket: anket2, surum: version.id });
    const cookie = cihazCerezi(await ac(d.token).expect(200))!;
    await gonder(d.token, cookie, {
      answers: { amount: '10000' },
      other: {},
    }).expect(400);
    await gonder(d.token, cookie, {
      answers: { amount: '3,5' },
      other: {},
    }).expect(204);
    expect(
      await q(
        'SELECT value_num::float AS amount FROM resp.answers WHERE question_id=$1',
        [question.id],
      ),
    ).toEqual({ amount: 3.5 });
  });

  it('3 maddeli liste ve 2 alanlı çoklu metin gönderimi tamamlanır, her madde / alan ayrı cevap satırı olur', async () => {
    let version = await q(
      'SELECT id FROM survey.versions WHERE survey_id=$1 AND no=4',
      [anket2],
    );
    if (!version) {
      version = await q(
        'INSERT INTO survey.versions(survey_id,no) VALUES ($1,4) RETURNING id',
        [anket2],
      );
      await q(
        `INSERT INTO survey.questions(version_id,key,type,text,settings,sort) VALUES
           ($1,'QL','repeat_list','Liste',$2,1), ($1,'QM','multi_text','Çoklu',$3,2)`,
        [
          version.id,
          JSON.stringify({ id: 'lst' }),
          JSON.stringify({ id: 'mt' }),
        ],
      );
    }
    // Tanım her çalıştırmada yazılır (anket test veritabanında kalıcı)
    const definition = {
      sections: [
        {
          id: 's',
          questions: [
            { id: 'lst', type: 'repeat_list' },
            {
              id: 'mt',
              type: 'multi_text',
              fields: [
                { id: 'ad', label: 'Ad' },
                { id: 'soyad', label: 'Soyad' },
              ],
            },
          ],
        },
      ],
    };
    await q(
      "UPDATE survey.versions SET state='published',published_at=now(),definition=$2 WHERE id=$1",
      [version.id, JSON.stringify(definition)],
    );
    const d = await davet({ anket: anket2, surum: version.id });
    const cookie = cihazCerezi(await ac(d.token).expect(200))!;
    await gonder(d.token, cookie, {
      answers: { lst: ['bir', 'iki', 'üç'], mt: { ad: 'Ali', soyad: 'Veli' } },
      other: {},
    }).expect(204);
    const sayilar = await pool.query(
      `SELECT q.key, count(*)::int AS n, count(a.comment_id)::int AS yorumlu
         FROM resp.answers a JOIN resp.responses r ON r.id=a.response_id
         JOIN survey.questions q ON q.id=a.question_id
        WHERE r.wave_id=$1 GROUP BY q.key ORDER BY q.key`,
      [d.dalga],
    );
    expect(sayilar.rows).toEqual([
      { key: 'QL', n: 3, yorumlu: 3 },
      { key: 'QM', n: 2, yorumlu: 2 },
    ]);
  });

  const CEVAP = {
    answers: {
      k1: 4,
      k2: 'Gizli Kişi çok yardımcı oldu, numaram 0555 123 45 67, nisan ayında da destek verdi',
      k3: '__other',
      k4: { x: 2, y: 5 },
      bilinmeyen: 'atlanır',
    },
    other: { k3: 'Kendi seçeneğim' },
  };

  it('cevap yazılır; yorumda isim ve telefon gizlenir, aslı şifreli saklanır; davet tamamlandı olur', async () => {
    const d = await davet({ anket: anket2, surum: surum2 });
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    await gonder(d.token, cerez, CEVAP).expect(204);

    const r = await q(
      `SELECT id, privacy_mode::text AS p, person_id, submitted_at, person_type, release_no, dealer_unit_id
         FROM resp.responses WHERE wave_id=$1`,
      [d.dalga],
    );
    expect(r).toMatchObject({
      p: 'anonymous',
      submitted_at: null,
      person_type: 'employee',
      release_no: null, // eşik altında: raporda henüz sayılmaz (Faz 4, K2)
      dealer_unit_id: null, // birim bayi değil
    });
    const cev = await pool.query(
      `SELECT q.key, a.value_num::float AS n, a.option_id IS NOT NULL AS o, a.row_id IS NOT NULL AS rw, a.comment_id IS NOT NULL AS c
         FROM resp.answers a JOIN survey.questions q ON q.id=a.question_id WHERE a.response_id=$1 ORDER BY q.key, a.id`,
      [r.id],
    );
    expect(cev.rows).toEqual([
      { key: 'Q1', n: 4, o: false, rw: false, c: false },
      { key: 'Q2', n: null, o: false, rw: false, c: true },
      { key: 'Q3', n: null, o: true, rw: false, c: true },
      { key: 'Q4', n: 2, o: false, rw: true, c: false },
      { key: 'Q4', n: 5, o: false, rw: true, c: false },
    ]);
    const yorum = (
      await pool.query(
        `SELECT text_ct, text_masked, masked_entities FROM resp.comments WHERE response_id=$1 ORDER BY id`,
        [r.id],
      )
    ).rows;
    expect(yorum[0].text_masked).toBe(
      '[isim gizlendi] çok yardımcı oldu, numaram [telefon gizlendi], nisan ayında da destek verdi',
    );
    expect(yorum[0].masked_entities).toMatchObject({ name: 1, phone: 1 });
    expect(yorum[0].text_ct.toString('utf8')).not.toContain('Gizli');
    expect(yorum[1].text_masked).toBe('Kendi seçeneğim');

    const inv = await q(
      `SELECT progress_state::text AS s, lease_holder FROM dist.invitations WHERE id=$1`,
      [d.id],
    );
    expect(inv).toEqual({ s: 'completed', lease_holder: null });
    expect((await ac(d.token, cerez).expect(200)).body).toEqual({
      status: 'completed',
      logoPosition: 'left',
    });
  });

  it('aynı anahtarla tekrar gönderim tek kayıt bırakır; başka anahtarla 410 döner', async () => {
    const d = await davet({ anket: anket2, surum: surum2 });
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    await gonder(d.token, cerez, CEVAP).expect(204);
    await gonder(d.token, cerez, CEVAP).expect(204);
    expect(
      (await gonder(d.token, cerez, CEVAP, 'baska').expect(410)).body.code,
    ).toBe('INVITATION_COMPLETED');
    const n = await q(
      `SELECT count(*)::int AS n FROM resp.responses WHERE wave_id=$1`,
      [d.dalga],
    );
    expect(n.n).toBe(1);
  });

  it('işlem logu: isimlide davet ve IP yazılır, anonimde yalnız gönderim yazılır', async () => {
    const kayitlar = (dalga: string, davetId: string) =>
      pool
        .query(
          `SELECT action, subject_type, subject_id, ip::text AS ip, actor_id FROM audit.log
            WHERE tenant_id=$1 AND action LIKE 'fill.%'
              AND ((subject_type='wave' AND subject_id=$2) OR (subject_type='invitation' AND subject_id=$3))
            ORDER BY id`,
          [tenantId, dalga, davetId],
        )
        .then((r) => r.rows);

    const isimli = await davet({
      anket: anket2,
      surum: surum2,
      gizlilik: 'named',
    });
    let c = cihazCerezi(await ac(isimli.token).expect(200))!;
    await ac(isimli.token, c).expect(200); // aynı cihazdan yeniden açılış loga yazılmaz
    await gonder(isimli.token, c, CEVAP).expect(204);
    const k1 = await kayitlar(isimli.dalga, isimli.id);
    expect(k1.map((r) => r.action)).toEqual(['fill.opened', 'fill.submitted']);
    for (const r of k1) {
      expect(r.subject_type).toBe('invitation');
      expect(r.ip).toBeTruthy();
      expect(r.actor_id).toBeNull();
    }

    const anonim = await davet({ anket: anket2, surum: surum2 });
    c = cihazCerezi(await ac(anonim.token).expect(200))!;
    await gonder(anonim.token, c, CEVAP).expect(204);
    const k2 = await kayitlar(anonim.dalga, anonim.id);
    expect(k2.map((r) => r.action)).toEqual(['fill.opened', 'fill.submitted']);
    for (const r of k2) {
      expect(r.subject_type).toBe('wave');
      expect(r.ip).toBeNull();
    }
  });

  it('isimli gönderimde gönderim saati tutulur; taslak silinir', async () => {
    const d = await davet({ anket: anket2, surum: surum2, gizlilik: 'named' });
    const cerez = cihazCerezi(await ac(d.token).expect(200))!;
    await sunucu
      .put(`/api/f/${d.token}/draft`)
      .set('Cookie', cerez)
      .send({ answers: { k1: 3 }, other: {}, position: 0 })
      .expect(204);
    await gonder(d.token, cerez, { answers: { k1: 5 }, other: {} }).expect(204);
    const r = await q(
      `SELECT submitted_at, release_no FROM resp.responses WHERE wave_id=$1`,
      [d.dalga],
    );
    expect(r.submitted_at).not.toBeNull();
    expect(r.release_no).toBe(0); // isimli cevap beklemez
    expect(
      await q(`SELECT 1 AS x FROM resp.drafts WHERE invitation_id=$1`, [d.id]),
    ).toBeUndefined();
  });

  it('bayi biriminde cevaba bayi yazılır', async () => {
    await pool.query(
      `UPDATE org.unit_types SET is_dealer = true WHERE id = (SELECT type_id FROM org.units WHERE id=$1)`,
      [birimId],
    );
    try {
      const d = await davet({ anket: anket2, surum: surum2 });
      const cerez = cihazCerezi(await ac(d.token).expect(200))!;
      await gonder(d.token, cerez, { answers: { k1: 5 }, other: {} }).expect(
        204,
      );
      const r = await q(
        `SELECT dealer_unit_id::text AS b FROM resp.responses WHERE wave_id=$1`,
        [d.dalga],
      );
      expect(r.b).toBe(String(birimId));
    } finally {
      await pool.query(
        `UPDATE org.unit_types SET is_dealer = false WHERE id = (SELECT type_id FROM org.units WHERE id=$1)`,
        [birimId],
      );
    }
  });

  it('başka cihazdan gönderilemez', async () => {
    const d = await davet({ anket: anket2, surum: surum2 });
    await ac(d.token).expect(200);
    expect((await gonder(d.token, null, CEVAP).expect(409)).body.code).toBe(
      'LOCKED_ELSEWHERE',
    );
  });
});
