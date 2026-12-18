// Doldurma ekranı e2e dosyalarının ortak kurulumu: uygulama, kiracı verisi ve yardımcılar.
// Her dosya kendi anahtarıyla ayrı kiracı kurar; dosyalar paralel koşabilir.
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { AppModule } from '../../../../src/app.module.js';
import { ApiExceptionFilter } from '../../../../src/common/http/api-exception.filter.js';
import { InviteTokenService } from '../../../../src/modules/messaging/services/invite-token.service.js';
import {
  SMS_DRIVER,
  type SmsGonderim,
} from '../../../../src/modules/messaging/messaging.types.js';
import { PeopleCryptoService } from '../../../../src/modules/people/services/people-crypto.service.js';
import { FillAbuseService } from '../../../../src/modules/fill/services/fill-abuse.service.js';

/** Test SMS sürücüsü: gidenleri kaydeder (devralma kodunu okumak için). */
export const surucu = {
  name: 'test',
  giden: [] as SmsGonderim[],
  async send(m: SmsGonderim) {
    this.giden.push(m);
    return { providerMsgId: `t-${this.giden.length}`, segments: 1 };
  },
};

export let app: NestExpressApplication;
export let pool: Pool;
export let sunucu: ReturnType<typeof request>;
export let tokens: InviteTokenService;
export let crypto: PeopleCryptoService;
export let fren: FillAbuseService;
export let tenantId: string;
export let birimId: string;
export let kullaniciId: string;
export let anketId: string;
export let surumId: string;
let sayac = 0;
let anahtar = '';

export const q = (s: string, p: unknown[] = []) =>
  pool.query(s, p).then((r) => r.rows[0]);

/** Dosyaya özel kısa anahtar (kiracı, e-posta gibi tekil değerlerde kullanılır). */
export const dosyaAnahtari = () => anahtar;

/** Uygulamayı ve dosyaya özel kiracı verisini kurar; her testten önce kiracıyı temizler. */
export function ortamiKur(dosya: string) {
  anahtar = dosya;
  const slug = `e2e-fill-${dosya}`;

  beforeAll(async () => {
    const modul = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SMS_DRIVER)
      .useValue(surucu)
      .compile();
    app = modul.createNestApplication<NestExpressApplication>({
      logger: ['error'],
    });
    app.useBodyParser('json', { limit: '10mb' }); // main.ts ile aynı (taslak sınırı 200 KB serviste)
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
    sunucu = request(app.getHttpServer());
    tokens = modul.get(InviteTokenService, { strict: false });
    crypto = modul.get(PeopleCryptoService, { strict: false });
    fren = modul.get(FillAbuseService, { strict: false });
    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    tenantId = (
      await q(
        `INSERT INTO sys.tenants (name, slug) VALUES ('E2E Doldurma',$1)
               ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [slug],
      )
    ).id;
    const tur = (
      await q(
        `INSERT INTO org.unit_types (tenant_id, code, name, icon) VALUES ($1,'e2e-fl','E2E','folder')
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId],
      )
    ).id;
    birimId = (
      await q(
        `INSERT INTO org.units (tenant_id, type_id, name, code, path, depth)
         VALUES ($1,$2,'Doldurma Kök','E2EFL','e2e_fl'::ltree,0)
         ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [tenantId, tur],
      )
    ).id;
    kullaniciId =
      (
        await q(`SELECT id FROM iam.users WHERE tenant_id=$1 AND email=$2`, [
          tenantId,
          `doldurma-${dosya}@e2e.local`,
        ])
      )?.id ??
      (
        await q(
          `INSERT INTO iam.users (tenant_id, name, email, password) VALUES ($1,'D',$2,'x') RETURNING id`,
          [tenantId, `doldurma-${dosya}@e2e.local`],
        )
      ).id;
    anketId =
      (
        await q(
          `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='Doldurma Anketi'`,
          [tenantId],
        )
      )?.id ??
      (
        await q(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Doldurma Anketi',$2,'live') RETURNING id`,
          [tenantId, kullaniciId],
        )
      ).id;
    surumId =
      (await q(`SELECT id FROM survey.versions WHERE survey_id=$1`, [anketId]))
        ?.id ??
      (
        await q(
          `INSERT INTO survey.versions (survey_id, no, state, definition, published_at) VALUES ($1,1,'published',$2,now()) RETURNING id`,
          [
            anketId,
            JSON.stringify({
              welcomeText: 'Hoş geldiniz',
              settings: { layout: 'question', showReview: true },
              sections: [
                {
                  id: 's1',
                  title: 'Bölüm',
                  questions: [
                    { id: 'k1', type: 'scale', text: 'Memnun musunuz?' },
                  ],
                },
              ],
            }),
          ],
        )
      ).id;
  });

  afterAll(async () => {
    await pool?.end();
    await app?.close();
  });

  beforeEach(async () => {
    fren.sifirla(); // hatalı deneme freni testler arasında birikmesin
    const w = `SELECT id FROM dist.waves WHERE tenant_id = $1`;
    // Cevaplar gönderime bağlı: en önce onlar silinir (yorumlar ve cevap satırları birlikte gider).
    await pool.query(`DELETE FROM resp.responses WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    // Taslaklar, oturumlar, kodlar ve kod mesajları davete bağlı: önce onlar silinir.
    await pool.query(
      `DELETE FROM dist.messages WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await pool.query(
      `DELETE FROM dist.takeover_codes WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await pool.query(
      `DELETE FROM resp.drafts WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await pool.query(
      `DELETE FROM dist.fill_sessions WHERE invitation_id IN (SELECT id FROM dist.invitations WHERE wave_id IN (${w}))`,
      [tenantId],
    );
    await pool.query(`DELETE FROM dist.invitations WHERE wave_id IN (${w})`, [
      tenantId,
    ]);
    await pool.query(`DELETE FROM dist.waves WHERE tenant_id = $1`, [tenantId]);
    await pool.query(`DELETE FROM people.persons WHERE tenant_id = $1`, [
      tenantId,
    ]);
  });
}

/** Gönderim + kişi + davet kurar, davetin şu anki linkinin token'ını döner. */
export async function davet(
  o: {
    anket?: string;
    surum?: string;
    gizlilik?: string;
    durum?: string;
    acilis?: string;
    kapanis?: string;
    devralma?: string;
  } = {},
) {
  const dalga = (
    await q(
      `INSERT INTO dist.waves (tenant_id, survey_id, version_id, name, opens_at, closes_at, state, takeover_policy, min_group, privacy_mode, created_by)
       VALUES ($1,$2,$3,'D',${o.acilis ?? "now() - interval '1 day'"},${o.kapanis ?? "now() + interval '7 days'"},$4,$5,7,$7::survey.privacy_mode,$6) RETURNING id`,
      [
        tenantId,
        o.anket ?? anketId,
        o.surum ?? surumId,
        o.durum ?? 'sending',
        o.devralma ?? 'otp',
        kullaniciId,
        o.gizlilik ?? 'anonymous',
      ],
    )
  ).id;
  const kisi = (
    await q(
      `INSERT INTO people.persons (tenant_id, first_name, last_name, unit_id, phone_last4) VALUES ($1,'Gizli','Kişi',$2,'4567') RETURNING id`,
      [tenantId, birimId],
    )
  ).id;
  const id = (
    await q(
      `INSERT INTO dist.invitations (wave_id, person_id, token_hash, unit_id_snap, unit_path_snap, person_type_snap)
       VALUES ($1,$2,$3,$4,'e2e_fl'::ltree,'employee') RETURNING id`,
      [
        dalga,
        kisi,
        Buffer.from(`yt-${anahtar}-${++sayac}-${Date.now()}`),
        birimId,
      ],
    )
  ).id as string;
  const t = tokens.token(id, 1);
  await pool.query(`UPDATE dist.invitations SET token_hash=$2 WHERE id=$1`, [
    id,
    t.hash,
  ]);
  return { id, token: t.token, dalga };
}

/** "Başla" (POST open): bağlama burada; GET yalnız bakar (28 Kasım). */
export const ac = (token: string, cerez?: string) => {
  const r = sunucu.post(`/api/f/${token}/open`);
  return cerez ? r.set('Cookie', cerez) : r;
};
export const bak = (token: string, cerez?: string) => {
  const r = sunucu.get(`/api/f/${token}`);
  return cerez ? r.set('Cookie', cerez) : r;
};
/** Yanıttaki cihaz çerezi ("anket_fill=…"), yoksa null. */
export function cihazCerezi(res: request.Response): string | null {
  const satirlar = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const s = satirlar.find((x) => x.startsWith('anket_fill='));
  return s ? s.split(';')[0]! : null;
}

/** Gönder/belge dosyaları için: soruları olan ikinci anket + `gonder` yardımcısı kurulumu. */
export let anket2: string;
export let surum2: string;

export function gonderAnketiniKur() {
  /** Soruları olan, yayınlanmış ikinci anket (yayınla aynı sıra: taslağa yaz, sonra yayınla). */
  beforeAll(async () => {
    anket2 =
      (
        await q(
          `SELECT id FROM survey.surveys WHERE tenant_id=$1 AND title='Gönder Anketi'`,
          [tenantId],
        )
      )?.id ??
      (
        await q(
          `INSERT INTO survey.surveys (tenant_id, title, owner_id, state) VALUES ($1,'Gönder Anketi',$2,'live') RETURNING id`,
          [tenantId, kullaniciId],
        )
      ).id;
    const v = await q(
      `SELECT id FROM survey.versions WHERE survey_id=$1 AND no=1`,
      [anket2],
    );
    if (v) {
      surum2 = v.id;
      return;
    }
    surum2 = (
      await q(
        `INSERT INTO survey.versions (survey_id, no) VALUES ($1,1) RETURNING id`,
        [anket2],
      )
    ).id;
    const soru = async (
      key: string,
      tip: string,
      kimlik: string,
      sira: number,
    ) =>
      (
        await q(
          `INSERT INTO survey.questions (version_id, key, type, text, settings, sort)
             VALUES ($1,$2,$3,'S',$4,$5) RETURNING id`,
          [surum2, key, tip, JSON.stringify({ id: kimlik }), sira],
        )
      ).id;
    await soru('Q1', 'scale5', 'k1', 1);
    await soru('Q2', 'long_text', 'k2', 2);
    const tek = await soru('Q3', 'single', 'k3', 3);
    for (const [i, val] of ['a', 'b', '__other'].entries()) {
      await pool.query(
        `INSERT INTO survey.question_options (question_id, value, label, is_other, sort) VALUES ($1,$2,$2,$3,$4)`,
        [tek, val, val === '__other', i + 1],
      );
    }
    const mat = await soru('Q4', 'matrix', 'k4', 4);
    for (const [i, r] of ['x', 'y'].entries()) {
      await pool.query(
        `INSERT INTO survey.matrix_rows (question_id, row_key, label, sort) VALUES ($1,$2,$2,$3)`,
        [mat, r, i + 1],
      );
    }
    await pool.query(
      `UPDATE survey.versions SET state='published', published_at=now(), definition=$2 WHERE id=$1`,
      [
        surum2,
        JSON.stringify({ sections: [{ id: 's', title: 'B', questions: [] }] }),
      ],
    );
  });

  beforeEach(async () => {
    await pool.query(
      `DELETE FROM resp.responses WHERE wave_id IN (SELECT id FROM dist.waves WHERE tenant_id=$1)`,
      [tenantId],
    );
    await pool.query(
      `DELETE FROM sys.idempotency_keys WHERE tenant_id=$1 AND key LIKE 'fill:%'`,
      [tenantId],
    );
  });
}

export const gonder = (
  token: string,
  cerez: string | null,
  govde: object,
  idemAnahtar = 'anahtar-1',
) => {
  const r = sunucu
    .post(`/api/f/${token}/submit`)
    .set('Idempotency-Key', idemAnahtar);
  return (cerez ? r.set('Cookie', cerez) : r).send(govde);
};
