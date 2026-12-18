// Mesaj şablonu uçlarının uçtan uca testleri.
// Sözleşme: frontend/packages/api/src/settings.ts (messageTemplatesApi)
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoginRateLimitGuard } from '../../../src/common/http/rate-limit.guard.js';
import { hashPassword } from '../../../src/modules/auth/lib/password.js';
import { cerez, kullaniciYaz, rolYaz } from '../../helpers/e2e.js';
import { E2eUygulama } from '../../helpers/e2e-app.js';

/** Süper admin: her şeyi yapabilir. */
const ADMIN = 'e2e-tpl-admin@ozbag.local';
/** messageTemplates.manage izni olan yönetici (süper admin DEĞİL). */
const SABLONCU = 'e2e-tpl-manager@ozbag.local';
/** İzni olmayan yönetici. */
const OKUR = 'e2e-tpl-reader@ozbag.local';
const PAROLA = 'E2eParola123';
const KOK_PATH = 'e2e_tpl_kok';

let app: NestExpressApplication;
let pool: Pool;
let sunucu: ReturnType<typeof request>;
let hizSiniri: LoginRateLimitGuard;
let tenantId: string;
let sabloncuId: string;

async function giris(email: string): Promise<string> {
  const res = await sunucu
    .post('/api/auth/login')
    .send({ email, password: PAROLA })
    .expect(200);
  return cerez(res);
}

function govde(ustu: Record<string, unknown> = {}) {
  return {
    name: 'Davet SMS',
    kind: 'invite',
    channel: 'sms',
    text: 'Merhaba {ad}, {anket_adi} anketimize katılmanızı rica ederiz: {link}',
    corporate: true,
    ...ustu,
  };
}

beforeAll(async () => {
  const e2e = await E2eUygulama.baslat({ logger: ['error'], pool: false });
  const modul = e2e.modul;
  app = e2e.app;
  sunucu = e2e.sunucu;
  hizSiniri = modul.get(LoginRateLimitGuard, { strict: false });
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await veriKur();
});

afterAll(async () => {
  await pool?.end();
  await app?.close();
});

beforeEach(async () => {
  hizSiniri.sifirla();
  await pool.query('DELETE FROM dist.message_templates WHERE tenant_id = $1', [
    tenantId,
  ]);
});

async function veriKur(): Promise<void> {
  const ozet = await hashPassword(PAROLA);
  const c = await pool.connect();
  try {
    await c.query('BEGIN');

    tenantId = (
      await c.query(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Şablonlar','e2e-templates')
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      )
    ).rows[0].id;

    const { PERMISSION_CATALOG } =
      await import('../../../src/common/security/permissions.js');
    for (const izin of PERMISSION_CATALOG) {
      await c.query(
        `INSERT INTO iam.permissions (name, module, is_sensitive) VALUES ($1,$2,$3)
         ON CONFLICT (name) DO UPDATE SET module = EXCLUDED.module`,
        [izin.code, izin.group, izin.sensitive],
      );
    }

    const turId = (
      await c.query(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon)
         VALUES ($1,'e2e-t-dept','E2E Departman','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).rows[0].id;

    const kokId = (
      await c.query(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth, parent_id)
         VALUES ($1,$2,'E2E Kök','E2ETKOK',$3::ltree,0,NULL)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, turId, KOK_PATH],
      )
    ).rows[0].id;

    const kullaniciKur = (email: string, ad: string, superAdmin: boolean) =>
      kullaniciYaz(c, tenantId, ozet, email, ad, superAdmin);

    const adminId = await kullaniciKur(ADMIN, 'E2E Şablon Admini', true);
    sabloncuId = await kullaniciKur(SABLONCU, 'E2E Şabloncu', false);
    const okurId = await kullaniciKur(OKUR, 'E2E Şablon Okuru', false);

    const rolKur = (ad: string, izinler: string[]) =>
      rolYaz(c, tenantId, ad, izinler);

    const sablonRol = await rolKur('E2E Şablon Yetkisi', [
      'messageTemplates.manage',
    ]);
    const okurRol = await rolKur('E2E Şablon Okuma', ['report.view']);

    const atama = async (userId: string, rolId: string) => {
      await c.query('DELETE FROM iam.role_assignments WHERE user_id=$1', [
        userId,
      ]);
      await c.query(
        `INSERT INTO iam.role_assignments
           (user_id, role_id, unit_id, unit_path, include_descendants, granted_by)
         VALUES ($1,$2,$3,$4::ltree,true,$5)`,
        [userId, rolId, kokId, KOK_PATH, adminId],
      );
    };

    await atama(sabloncuId, sablonRol);
    await atama(okurId, okurRol);

    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

describe('mesaj şablonları — yetki', () => {
  it('oturumsuz 401; izni olmayan 403', async () => {
    await sunucu.get('/api/message-templates').expect(401);

    const oturum = await giris(OKUR);
    const res = await sunucu
      .get('/api/message-templates')
      .set('Cookie', oturum)
      .expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('messageTemplates.manage izni yeterli (süper admin şartı yok)', async () => {
    const oturum = await giris(SABLONCU);
    const res = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    expect(res.body).toMatchObject({
      name: 'Davet SMS',
      updatedBy: 'E2E Şabloncu',
    });
  });
});

describe('mesaj şablonları — metin kuralları', () => {
  it('tanınmayan yer tutucu reddedilir', async () => {
    const oturum = await giris(ADMIN);
    const res = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: 'Merhaba {isim}, anket: {link}' }))
      .expect(422);
    expect(res.body.details?.text ?? res.body.fields?.text).toContain(
      'unknownPlaceholder',
    );
  });

  it('yeni değişkenler ve takma adlar kabul edilir; konuda {link} yine olmaz', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          text: '{ad} {soyad} {ad_soyad} {birim} {kurum} {olay_tarihi} {bayi_adi} {islem_tarihi} {link}',
        }),
      )
      .expect(201);
    const eposta = {
      name: 'Posta',
      kind: 'invite',
      channel: 'email',
      corporate: true,
      text: '{ad_soyad}: {link}',
    };
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send({ ...eposta, subject: '{birim} anketi' })
      .expect(201);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send({ ...eposta, subject: 'Anket {link}' })
      .expect(422);
  });

  it('olay alanı yalnız "mesajda kullan" açıksa geçerli; kapatılınca ya da silinince tanımsız', async () => {
    const oturum = await giris(ADMIN);
    const kod = 'f_a1b2c3d4e5';
    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
    await pool.query(
      `INSERT INTO dist.event_fields (tenant_id, code, label, name_key, kind, in_messages)
       VALUES ($1, $2, 'Ürün', 'urun', 'text', false)`,
      [tenantId, kod],
    );
    const dene = () =>
      sunucu
        .post('/api/message-templates')
        .set('Cookie', oturum)
        .send(govde({ text: `Ürün {${kod}} {link}` }));
    const red = await dene().expect(422);
    expect(red.body.details?.text ?? red.body.fields?.text).toBe(
      `unknownPlaceholder:${kod}`,
    );

    await pool.query(
      'UPDATE dist.event_fields SET in_messages = true WHERE tenant_id = $1',
      [tenantId],
    );
    await dene().expect(201);

    // Uç: yalnız açık alanlar, örnek değerle
    const yp = await sunucu
      .get('/api/settings/placeholders')
      .set('Cookie', oturum)
      .expect(200);
    expect(yp.body.base.map((b: { key: string }) => b.key)).toContain('soyad');
    expect(yp.body.eventFields).toEqual([
      { code: kod, label: 'Ürün', sample: 'Örnek metin' },
    ]);

    await pool.query('DELETE FROM dist.event_fields WHERE tenant_id = $1', [
      tenantId,
    ]);
    await dene().expect(422);
    const okur = await giris(OKUR);
    await sunucu
      .get('/api/settings/placeholders')
      .set('Cookie', okur)
      .expect(403);
  });

  it('davet metninde {link} zorunlu, hatırlatmada değil', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: 'Merhaba {ad}, anketimize katılın.' }))
      .expect(422);

    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'Hatırlatma',
          kind: 'reminder',
          text: 'Merhaba {ad}, hatırlatmak isteriz.',
        }),
      )
      .expect(201);
  });

  it('boş ad ve boş metin reddedilir', async () => {
    const oturum = await giris(ADMIN);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: '   ' }))
      .expect(422);
    await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ text: '   ' }))
      .expect(422);
  });
});

describe('mesaj şablonları — e-posta', () => {
  it('konu zorunlu; konu ve gövde saklanır, görünümde döner', async () => {
    const oturum = await giris(ADMIN);
    const eksik = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'E-posta konusuz', channel: 'email' }))
      .expect(422);
    expect(eksik.body.fields).toMatchObject({ subject: 'required' });

    const res = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'E-posta daveti',
          channel: 'email',
          subject: '{anket_adi} anketi',
          text: 'Merhaba {ad},\n\nAnket: {link}',
        }),
      )
      .expect(201);
    expect(res.body).toMatchObject({
      channel: 'email',
      subject: '{anket_adi} anketi',
      waTemplateName: null,
    });
  });

  it('devralma kodu e-postayla olmaz; konuda bağlantı yer tutucusu olmaz', async () => {
    const oturum = await giris(ADMIN);
    const devralma = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'E-posta kod',
          channel: 'email',
          kind: 'takeover',
          subject: 'Kod',
          text: 'Kod: {kod}',
        }),
      )
      .expect(422);
    expect(devralma.body.fields).toMatchObject({ kind: 'emailTakeover' });
    const konu = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'E-posta konu linkli',
          channel: 'email',
          subject: 'Tıkla {link}',
        }),
      )
      .expect(422);
    expect(konu.body.fields.subject).toContain('unknownPlaceholder');
  });
});

describe('mesaj şablonları — varsayılan ve silme', () => {
  it('varsayılan kanal + tür başına tektir', async () => {
    const oturum = await giris(ADMIN);
    const bir = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    const iki = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'Davet SMS 2' }))
      .expect(201);

    await sunucu
      .post(`/api/message-templates/${bir.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);
    await sunucu
      .post(`/api/message-templates/${iki.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    const liste = await sunucu
      .get('/api/message-templates')
      .set('Cookie', oturum)
      .expect(200);
    const varsayilanlar = liste.body.filter(
      (t: { isDefault: boolean }) => t.isDefault,
    );
    expect(varsayilanlar).toHaveLength(1);
    expect(varsayilanlar[0].id).toBe(iki.body.id);

    // Aynı türün WhatsApp varsayılanı ayrıdır: ikisi birlikte durabilir.
    const wa = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(
        govde({
          name: 'Davet WA',
          channel: 'whatsapp',
          waTemplateName: 'anket_davet',
        }),
      )
      .expect(201);
    await sunucu
      .post(`/api/message-templates/${wa.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    const sonra = await sunucu
      .get('/api/message-templates')
      .set('Cookie', oturum)
      .expect(200);
    expect(
      sonra.body.filter((t: { isDefault: boolean }) => t.isDefault),
    ).toHaveLength(2);
  });

  it('WhatsApp şablonu: Meta adı zorunlu, biçim denetlenir; Meta hesabı yoksa onay "bekliyor"', async () => {
    const oturum = await giris(ADMIN);
    const yolla = (ustu: Record<string, unknown>) =>
      sunucu
        .post('/api/message-templates')
        .set('Cookie', oturum)
        .send(govde({ channel: 'whatsapp', ...ustu }));
    expect((await yolla({}).expect(422)).body.fields).toEqual({
      waTemplateName: 'required',
    });
    expect(
      (
        await yolla({ waTemplateName: 'Anket Davet', waLang: 'turkce' }).expect(
          422,
        )
      ).body.fields,
    ).toEqual({
      waTemplateName: 'format',
      waLang: 'format',
    });
    const wa = (
      await yolla({
        name: 'WA davet',
        waTemplateName: 'anket_davet',
        waLang: 'en_US',
      }).expect(201)
    ).body;
    expect(wa).toMatchObject({
      waTemplateName: 'anket_davet',
      waLang: 'en_US',
      waApproval: 'pending',
    });
    // Yenile: hesap yokken sorulamaz, durum korunur
    const y = await sunucu
      .post(`/api/message-templates/${wa.id}/wa-status`)
      .set('Cookie', oturum)
      .expect(200);
    expect(y.body.waApproval).toBe('pending');

    const sms = (
      await sunucu
        .post('/api/message-templates')
        .set('Cookie', oturum)
        .send(govde({ name: 'SMS x' }))
        .expect(201)
    ).body;
    expect(sms).toMatchObject({
      waTemplateName: null,
      waLang: null,
      waApproval: null,
    });
    await sunucu
      .post(`/api/message-templates/${sms.id}/wa-status`)
      .set('Cookie', oturum)
      .expect(422);
  });

  it('kişisel şablon varsayılan yapılamaz', async () => {
    const oturum = await giris(ADMIN);
    const kisisel = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde({ name: 'Kişisel', corporate: false }))
      .expect(201);

    const res = await sunucu
      .post(`/api/message-templates/${kisisel.body.id}/default`)
      .set('Cookie', oturum)
      .expect(422);
    expect(res.body.code).toBe('VALIDATION');
  });

  it('varsayılan şablon silinemez: 409 TEMPLATE_DEFAULT', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await sunucu
      .post(`/api/message-templates/${t.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    const res = await sunucu
      .delete(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .expect(409);
    expect(res.body.code).toBe('TEMPLATE_DEFAULT');
  });

  it('varsayılandan çıkarılan şablon silinebilir (tek şablonlu kurum kilitlenmez)', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await sunucu
      .post(`/api/message-templates/${t.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    await sunucu
      .delete(`/api/message-templates/${t.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);

    const liste = await sunucu
      .get('/api/message-templates')
      .set('Cookie', oturum)
      .expect(200);
    expect(
      liste.body.find((x: { id: string }) => x.id === t.body.id).isDefault,
    ).toBe(false);

    // Artık silinebilir: başka şablonu varsayılan yapmaya gerek kalmadı.
    await sunucu
      .delete(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .expect(204);

    // Kaydı şablonun kimliğiyle arıyoruz: günlük testler arasında temizlenmiyor,
    // yalnız eyleme bakmak önceki çalıştırmaların kayıtlarını da sayardı.
    const kayit = await pool.query(
      `SELECT 1 FROM audit.log
        WHERE tenant_id = $1 AND action = 'messageTemplate.clearDefault' AND subject_id = $2`,
      [tenantId, t.body.id],
    );
    expect(kayit.rowCount).toBe(1);
  });

  it('varsayılan olmayan şablonda varsayılandan çıkarma hata vermez', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);
    await sunucu
      .delete(`/api/message-templates/${t.body.id}/default`)
      .set('Cookie', oturum)
      .expect(204);
  });

  it('kullanılmamış şablon silinir', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    await sunucu
      .delete(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .expect(204);

    const kalan = await pool.query(
      'SELECT 1 FROM dist.message_templates WHERE id = $1',
      [t.body.id],
    );
    expect(kalan.rowCount).toBe(0);
  });
});

describe('mesaj şablonları — kişisel şablon', () => {
  it('başkasının kişisel şablonu listede görünmez ve düzenlenemez', async () => {
    const sabloncu = await giris(SABLONCU);
    const kisisel = await sunucu
      .post('/api/message-templates')
      .set('Cookie', sabloncu)
      .send(govde({ name: 'Şabloncunun kendi metni', corporate: false }))
      .expect(201);

    // Sahibi görüyor.
    const kendi = await sunucu
      .get('/api/message-templates')
      .set('Cookie', sabloncu)
      .expect(200);
    expect(kendi.body.map((t: { id: string }) => t.id)).toContain(
      kisisel.body.id,
    );

    // Süper admin bile başkasının kişisel şablonunu görmez.
    const admin = await giris(ADMIN);
    const adminListe = await sunucu
      .get('/api/message-templates')
      .set('Cookie', admin)
      .expect(200);
    expect(adminListe.body.map((t: { id: string }) => t.id)).not.toContain(
      kisisel.body.id,
    );

    const res = await sunucu
      .put(`/api/message-templates/${kisisel.body.id}`)
      .set('Cookie', admin)
      .send(govde())
      .expect(404);
    expect(res.body.code).toBe('TEMPLATE_NOT_FOUND');
  });

  it('güncelleme metin değişti mi bilgisini denetime yazar', async () => {
    const oturum = await giris(ADMIN);
    const t = await sunucu
      .post('/api/message-templates')
      .set('Cookie', oturum)
      .send(govde())
      .expect(201);

    await sunucu
      .put(`/api/message-templates/${t.body.id}`)
      .set('Cookie', oturum)
      .send(govde({ name: 'Davet SMS (yeni)' }))
      .expect(200);

    const kayit = await pool.query<{ meta: Record<string, unknown> }>(
      `SELECT meta FROM audit.log WHERE tenant_id = $1 AND action = 'messageTemplate.update'
        ORDER BY id DESC LIMIT 1`,
      [tenantId],
    );
    expect(kayit.rows[0]!.meta).toMatchObject({
      name: 'Davet SMS (yeni)',
      textChanged: false,
    });
  });
});
