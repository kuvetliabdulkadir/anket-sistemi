// Soru raporu: fotoğraf galerisi ve belgeler (2FA zorunlu indirme, denetim kaydı).
import { generateSync } from 'otplib';
import { describe, expect, it } from 'vitest';
import {
  SAHIP,
  al,
  anketId,
  oturum,
  pool,
  sunucu,
  tenantId,
  ortamiKur,
} from './ortam.js';

ortamiKur('medya');

describe('Soru raporu: fotoğraf ve belgeler', () => {
  it('fotoğraf galerisi yalnız ilgili sorunun görsellerini verir', async () => {
    const ids = await al('/questions/pic/photos');
    expect(ids).toHaveLength(6);
    const archive = () =>
      sunucu
        .post('/api/reports/' + anketId + '/questions/pic/photos/export')
        .set('Cookie', oturum);
    expect((await archive().expect(403)).body.code).toBe('TOTP_REQUIRED');
    try {
      const setup = await sunucu
        .post('/api/auth/totp/setup')
        .set('Cookie', oturum)
        .expect(200);
      await sunucu
        .post('/api/auth/totp/confirm')
        .set('Cookie', oturum)
        .send({ code: generateSync({ secret: setup.body.secret }) })
        .expect(200);
      expect((await archive().expect(201)).body).toEqual(ids);
      expect(
        (await archive().send({ photoId: ids[0] }).expect(201)).body,
      ).toEqual([ids[0]]);
      await al('/questions/pic/photos/' + ids[0] + '/bad', 404);
    } finally {
      const owner =
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)';
      await pool.query(
        'DELETE FROM iam.totp_recovery_codes WHERE user_id IN (' + owner + ')',
        [tenantId, SAHIP],
      );
      await pool.query(
        'DELETE FROM iam.user_totp WHERE user_id IN (' + owner + ')',
        [tenantId, SAHIP],
      );
    }
    expect(await al('/questions/pic/photos/' + ids[0] + '/thumb')).toEqual(
      Buffer.from('thumb'),
    );
    expect(await al('/questions/pic/photos/' + ids[0] + '/full')).toEqual(
      Buffer.from('full'),
    );
    await al('/questions/az/photos/' + ids[0] + '/full', 404);
  });
  it('belgeler: liste, tarayıcıda açılır, indirme 2FA ister ve denetime yazılır', async () => {
    const docs = await al('/questions/pic/documents');
    // Sıra veritabanı harmanlamasına bağlı: adla bul
    expect(docs.map((d: { name: string }) => d.name).sort()).toEqual(
      ['liste.csv', 'Çalışma.pdf'].sort(),
    );
    const pdf = docs.find((d: { name: string }) => d.name === 'Çalışma.pdf'),
      csv = docs.find((d: { name: string }) => d.name === 'liste.csv');
    const view = await sunucu
      .get(`/api/reports/${anketId}/questions/pic/documents/${pdf.id}/view`)
      .set('Cookie', oturum)
      .expect(200)
      .expect('Content-Type', /application\/pdf/)
      .expect('X-Content-Type-Options', 'nosniff');
    expect(view.headers['content-disposition']).toMatch(
      /^inline;.*filename\*=UTF-8''%C3%87al%C4%B1%C5%9Fma\.pdf/,
    );
    // CSV de açılır (panel görüntüleyicisi okur); doğrudan gidilirse iner
    const csvView = await sunucu
      .get(`/api/reports/${anketId}/questions/pic/documents/${csv.id}/view`)
      .set('Cookie', oturum)
      .expect(200);
    expect(csvView.headers['content-disposition']).toMatch(/^attachment;/);
    // Fotoğraf kimliği belge ucundan alınamaz
    const [fotoId] = await al('/questions/pic/photos');
    await al(`/questions/pic/documents/${fotoId}/view`, 404);
    const indir = (doc: string) =>
      sunucu
        .post(`/api/reports/${anketId}/questions/pic/documents/${doc}/download`)
        .set('Cookie', oturum);
    expect((await indir(csv.id).expect(403)).body.code).toBe('TOTP_REQUIRED');
    try {
      const setup = await sunucu
        .post('/api/auth/totp/setup')
        .set('Cookie', oturum)
        .expect(200);
      await sunucu
        .post('/api/auth/totp/confirm')
        .set('Cookie', oturum)
        .send({ code: generateSync({ secret: setup.body.secret }) })
        .expect(200);
      const res = await indir(csv.id)
        .expect(200)
        .expect('Content-Type', /text\/csv/);
      expect(res.headers['content-disposition']).toMatch(/^attachment;/);
      const kayit = await pool.query(
        `SELECT meta FROM audit.log WHERE tenant_id=$1 AND action='report.exported'
        AND meta->>'format'='document' ORDER BY id DESC LIMIT 1`,
        [tenantId],
      );
      expect(kayit.rows[0]?.meta).toMatchObject({
        documentId: csv.id,
        question: 'pic',
        count: 1,
      });
    } finally {
      const owner =
        'SELECT id FROM iam.users WHERE tenant_id=$1 AND lower(email)=lower($2)';
      await pool.query(
        'DELETE FROM iam.totp_recovery_codes WHERE user_id IN (' + owner + ')',
        [tenantId, SAHIP],
      );
      await pool.query(
        'DELETE FROM iam.user_totp WHERE user_id IN (' + owner + ')',
        [tenantId, SAHIP],
      );
    }
  });
});
