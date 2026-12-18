// Fotoğraf ve belge yükleme uçları: doğrulama, tekrar yükleme, gönderimde cevaba bağlanma.

import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { SchedulerRepository } from '../../../../src/modules/scheduler/repositories/scheduler.repository.js';
import {
  ac,
  anket2,
  app,
  cihazCerezi,
  davet,
  gonder,
  gonderAnketiniKur,
  ortamiKur,
  q,
  sunucu,
  tenantId,
} from './ortam.js';

ortamiKur('documents');
gonderAnketiniKur();

describe('fotoğraf ve belge yükleme', () => {
  it('fotoğraf davete bağlanır, başka davette kullanılamaz ve cevapla silinir', async () => {
    let version = await q(
      'SELECT id FROM survey.versions WHERE survey_id=$1 AND no=2',
      [anket2],
    );
    if (!version) {
      version = await q(
        'INSERT INTO survey.versions(survey_id,no) VALUES ($1,2) RETURNING id',
        [anket2],
      );
      await q(
        `INSERT INTO survey.questions(version_id,key,type,text,settings,sort)
        VALUES ($1,'Q1','photo','Fotoğraf','{"id":"pic"}',1)`,
        [version.id],
      );
      await q(
        `UPDATE survey.versions SET state='published',published_at=now(),definition=$2 WHERE id=$1`,
        [
          version.id,
          JSON.stringify({
            sections: [
              {
                id: 's',
                questions: [{ id: 'pic', type: 'photo', required: true }],
              },
            ],
          }),
        ],
      );
    }
    const options = { anket: anket2, surum: version.id };
    const a = await davet(options);
    const b = await davet(options);
    const cookie = cihazCerezi(await ac(a.token).expect(200))!;
    const other = cihazCerezi(await ac(b.token).expect(200))!;
    const png = await sharp({
      create: { width: 20, height: 20, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    const upload = (data: Buffer) =>
      sunucu
        .post(`/api/f/${a.token}/photos/pic`)
        .set('Cookie', cookie)
        .attach('photo', data, 'p.png');
    await upload(Buffer.from('bad')).expect(400);
    const temporary = await upload(png)
      .expect(201)
      .expect('Cache-Control', 'no-store');
    const path = '/api/f/' + a.token + '/photos/pic/' + temporary.body.id;
    await sunucu.get(path).set('Cookie', cookie).expect(200);
    await sunucu
      .get(path.replace(a.token, b.token))
      .set('Cookie', other)
      .expect(404);
    await sunucu.delete(path).set('Cookie', cookie).expect(204);
    await sunucu.get(path).set('Cookie', cookie).expect(404);
    const { body } = await upload(png).expect(201);
    // Aynı fotoğraf aynı soruya ikinci kez yeni satır açmaz, var olanın kimliği döner
    const again = await upload(png).expect(201);
    expect(again.body).toEqual({ id: body.id, duplicate: true });
    expect(body.duplicate).toBe(false);
    // Taslakta süresi dolmuş fotoğraf kalırsa yeniden açılışta cevaptan çıkarılır
    const renkli = (background: string) =>
      sharp({ create: { width: 20, height: 20, channels: 3, background } })
        .png()
        .toBuffer();
    const unused = (await upload(await renkli('red')).expect(201)).body.id;
    const expired = (await upload(await renkli('green')).expect(201)).body.id;
    await q(
      `UPDATE resp.photos SET expires_at=now()-interval '1 second' WHERE id=$1`,
      [expired],
    );
    await sunucu
      .put(`/api/f/${a.token}/draft`)
      .set('Cookie', cookie)
      .send({ answers: { pic: [body.id, expired] }, other: {}, position: 0 })
      .expect(204);
    const reopened = await ac(a.token, cookie).expect(200);
    expect(reopened.body.draft.answers.pic).toEqual([body.id]);
    const payload = { answers: { pic: [body.id] }, other: {} };
    await gonder(b.token, other, payload).expect(400);
    await gonder(a.token, cookie, payload).expect(204);
    // Cevaba girmeyen fotoğraflar gönderimle hemen silinir
    expect(
      await q('SELECT id FROM resp.photos WHERE id = ANY($1::uuid[])', [
        [unused, expired, temporary.body.id],
      ]),
    ).toBeUndefined();
    const photo = await q('SELECT * FROM resp.photos WHERE id=$1', [body.id]);
    expect(photo.invitation_id).toBeNull();
    expect(photo.response_id).toBeTruthy();
    const scheduler = app.get(SchedulerRepository);
    const prevLimit = process.env.PHOTO_SINIR_GB;
    const keys = ['retention.photo_days'];
    try {
      process.env.PHOTO_SINIR_GB = String(1 / 1024);
      await q(
        `INSERT INTO sys.settings(tenant_id,key,value) VALUES ($1,'retention.photo_days','30')`,
        [tenantId],
      );
      const pending = await q(
        'INSERT INTO resp.photos(invitation_id,question_id,image,thumb) VALUES ($1,$2,$3,$4) RETURNING id, expires_at',
        [b.id, photo.question_id, Buffer.alloc(1048576), photo.thumb],
      );
      const uploadOther = () =>
        sunucu
          .post('/api/f/' + b.token + '/photos/pic')
          .set('Cookie', other)
          .attach('photo', png, 'p.png');
      await scheduler.purgePendingPhotos(
        new Date(pending.expires_at.getTime() - 1000),
        tenantId,
      );
      await uploadOther().expect(507);
      await scheduler.purgePendingPhotos(
        new Date(pending.expires_at.getTime() + 1000),
        tenantId,
      );
      expect(
        await q('SELECT id FROM resp.photos WHERE id=$1', [pending.id]),
      ).toBeUndefined();
      await uploadOther().expect(201);
      const end = await q(`SELECT closes_at FROM dist.waves WHERE id=$1`, [
        a.dalga,
      ]);
      await q(`UPDATE dist.waves SET state='completed' WHERE id=$1`, [a.dalga]);
      // Eski 30 günlük ayar, kapalı gönderimin fotoğrafını silemez.
      await scheduler.purgePendingPhotos(
        new Date(end.closes_at.getTime() + 31 * 86400000),
        tenantId,
      );
      expect(
        await q('SELECT id FROM resp.photos WHERE id=$1', [body.id]),
      ).toBeDefined();
    } finally {
      if (prevLimit === undefined) delete process.env.PHOTO_SINIR_GB;
      else process.env.PHOTO_SINIR_GB = prevLimit;
      await q(
        'DELETE FROM sys.settings WHERE tenant_id=$1 AND key=ANY($2::text[])',
        [tenantId, keys],
      );
    }
    await q('DELETE FROM resp.responses WHERE id=$1', [photo.response_id]);
    expect(
      await q('SELECT id FROM resp.photos WHERE id=$1', [body.id]),
    ).toBeUndefined();
  });

  it('belge kabul eden soru: PDF yüklenir, güvensiz PDF ve fotoğraf reddedilir, gönderimde cevaba bağlanır', async () => {
    let version = await q(
      'SELECT id FROM survey.versions WHERE survey_id=$1 AND no=9',
      [anket2],
    );
    if (!version) {
      version = await q(
        'INSERT INTO survey.versions(survey_id,no) VALUES ($1,9) RETURNING id',
        [anket2],
      );
      await q(
        `INSERT INTO survey.questions(version_id,key,type,text,settings,sort)
        VALUES ($1,'Q1','photo','Belge','{"id":"doc","accept":["document"],"maxDocs":4}',1)`,
        [version.id],
      );
      await q(
        `UPDATE survey.versions SET state='published',published_at=now(),definition=$2 WHERE id=$1`,
        [
          version.id,
          JSON.stringify({
            sections: [
              {
                id: 's',
                questions: [
                  {
                    id: 'doc',
                    type: 'photo',
                    required: true,
                    accept: ['document'],
                    maxDocs: 4,
                  },
                ],
              },
            ],
          }),
        ],
      );
    }
    const a = await davet({ anket: anket2, surum: version.id });
    const cookie = cihazCerezi(await ac(a.token).expect(200))!;
    const pdf = (govde: string) =>
      Buffer.from(
        `%PDF-1.7\n1 0 obj\n<< ${govde} >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
      );
    const yukle = (data: Buffer, ad: string) =>
      sunucu
        .post(`/api/f/${a.token}/documents/doc`)
        .set('Cookie', cookie)
        .attach('document', data, ad);

    // Yalnız belge kabul eden soruya fotoğraf yüklenemez
    const png = await sharp({
      create: { width: 20, height: 20, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    const foto = await sunucu
      .post(`/api/f/${a.token}/photos/doc`)
      .set('Cookie', cookie)
      .attach('photo', png, 'p.png')
      .expect(400);
    expect(foto.body.code).toBe('PHOTO_KIND_NOT_ALLOWED');

    expect(
      (
        await yukle(
          pdf('/S /JavaScript /JS (app.alert(1))'),
          'kotu.pdf',
        ).expect(400)
      ).body.code,
    ).toBe('DOCUMENT_UNSAFE');
    expect(
      (await yukle(Buffer.from('MZ program'), 'a.pdf').expect(400)).body.code,
    ).toBe('DOCUMENT_INVALID');

    // Türkçe ad korunur; uzantı içerikten
    const ok = await yukle(pdf('/Type /Catalog'), 'Çalışma Raporu.pdf')
      .expect(201)
      .expect('Cache-Control', 'no-store');
    expect(ok.body).toMatchObject({
      name: 'Çalışma Raporu.pdf',
      mime: 'application/pdf',
      duplicate: false,
    });
    const bilgi = await sunucu
      .get(`/api/f/${a.token}/documents/doc/${ok.body.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(bilgi.body).toMatchObject({
      name: 'Çalışma Raporu.pdf',
      mime: 'application/pdf',
    });
    const acik = await sunucu
      .get(`/api/f/${a.token}/documents/doc/${ok.body.id}/view`)
      .set('Cookie', cookie)
      .expect(200)
      .expect('Content-Type', /application\/pdf/)
      .expect('X-Content-Type-Options', 'nosniff');
    expect(acik.headers['content-disposition']).toMatch(/^inline;/);
    // Çerez olmadan belge okunamaz
    await sunucu
      .get(`/api/f/${a.token}/documents/doc/${ok.body.id}/view`)
      .expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
    // Aynı belge ikinci kez yeni satır açmaz
    expect(
      (await yukle(pdf('/Type /Catalog'), 'kopya.pdf').expect(201)).body,
    ).toMatchObject({ id: ok.body.id, duplicate: true });

    await gonder(a.token, cookie, {
      answers: { doc: [ok.body.id] },
      other: {},
    }).expect(204);
    const satir = await q(
      'SELECT kind, name, mime, response_id, invitation_id FROM resp.photos WHERE id=$1',
      [ok.body.id],
    );
    expect(satir).toMatchObject({
      kind: 'document',
      name: 'Çalışma Raporu.pdf',
      mime: 'application/pdf',
      invitation_id: null,
    });
    expect(satir.response_id).toBeTruthy();
    const cevap = await q(
      'SELECT photo_count FROM resp.answers WHERE response_id=$1',
      [satir.response_id],
    );
    expect(cevap.photo_count).toBe(1);
    await q('DELETE FROM resp.responses WHERE id=$1', [satir.response_id]);
  });
});
