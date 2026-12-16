// Gerçek backend + test veritabanı: anketin baştan sona yolu.
// Yönetici girişi (ekran) → anket oluşturma ve yayımlama (API) → SMS'li gönderim (sahte sürücü,
// gerçek mesaj gitmez) → katılımcının doldurması (doldurma ekranı) → rapor (ekran + API).
// Ayrıca anonim ankette eşik kuralı: 5 kişinin altındaki kitleye gönderim kurulamaz.
import { createRequire } from 'node:module';
import { createHash, createHmac, hkdfSync } from 'node:crypto';
import { writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { FILL_PORT, TEST_ANAHTARI } from '../helpers/live-ortam';

const ADMIN = 'e2e-live-admin@ozbag.local';
const PAROLA = 'E2eCanli12345';
const BACKEND = resolve(__dirname, '../../../backend-nest');

/** Backend gibi önce süreç ortamındaki, yoksa .env.test'teki adresi kullanır. */
function testVeritabani(): string {
  const url =
    process.env.DATABASE_URL ??
    parseEnv(readFileSync(join(BACKEND, '.env.test'), 'utf8')).DATABASE_URL ??
    '';
  if (!/\/[a-z0-9_]+_test(\?|$)/i.test(url))
    throw new Error('DATABASE_URL bir *_test veritabanı göstermeli');
  return url;
}

/** Davetin doldurma token'ı: backend'deki invite-link.ts + keys.ts ile aynı hesap. */
function davetTokeni(davetId: string, surum: number): string {
  const anahtar = Buffer.from(
    hkdfSync('sha256', Buffer.from(TEST_ANAHTARI, 'base64'), Buffer.alloc(0), 'invite-token', 32),
  );
  return createHmac('sha256', anahtar).update(`${davetId}.${surum}`, 'utf8').digest('base64url');
}

/** Gönderimin tek davetini okur (token veritabanında saklanmaz; yalnız kimlik ve sürüm). */
async function davetBul(gonderimId: string): Promise<{ id: string; surum: number }> {
  const { Client } = createRequire(join(BACKEND, 'package.json'))('pg');
  const c = new Client({ connectionString: testVeritabani() });
  await c.connect();
  try {
    const r = await c.query(
      'SELECT id::text AS id, token_ver AS surum FROM dist.invitations WHERE wave_id = $1',
      [gonderimId],
    );
    expect(r.rows).toHaveLength(1);
    return { id: r.rows[0].id, surum: Number(r.rows[0].surum) };
  } finally {
    await c.end();
  }
}

async function girisTamam(page: Page) {
  await page.goto('/');
  await page.locator('#login-email').fill(ADMIN);
  await page.locator('#login-password').fill(PAROLA);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(page.locator('#login-email')).toHaveCount(0);
}

async function tamam<T>(res: Awaited<ReturnType<APIRequestContext['get']>>): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  const metin = await res.text();
  return (metin ? JSON.parse(metin) : undefined) as T;
}

/** Her koşuda yeni bir kişi: telefon benzersiz olmalı (kurum içi tekrar kontrolü). */
async function kisiEkle(api: APIRequestContext, ek: string): Promise<string> {
  const { units } = await tamam<{ units: { id: string; name: string }[] }>(
    await api.get('/api/units'),
  );
  const birim = units.find((b) => b.name === 'Canlı Merkez') ?? units[0];
  const telefon = `+90555${String(Date.now()).slice(-7)}`;
  const kisi = await tamam<{ id: string }>(
    await api.post('/api/people', {
      data: {
        firstName: 'Katılımcı',
        lastName: ek,
        phone: telefon,
        email: '',
        externalRef: `LIVE-${Date.now()}`,
        unitId: String(birim!.id),
        smsOk: true,
        whatsappOk: false,
        groupIds: [],
        roles: ['employee'],
      },
    }),
  );
  return String(kisi.id);
}

/** Tek sorulu anket açar, taslağı yazar ve yayımlar. */
async function anketYayimla(
  api: APIRequestContext,
  baslik: string,
  ayarlar: Record<string, unknown>,
  photo = false,
): Promise<string> {
  const { id } = await tamam<{ id: string }>(
    await api.post('/api/surveys', {
      data: { title: baslik, categoryId: null, source: { kind: 'blank' } },
    }),
  );
  await tamam(
    await api.put(`/api/surveys/${id}/draft`, {
      data: {
        title: baslik,
        subtitle: '',
        categoryId: null,
        welcomeText: 'Merhaba',
        thankYouText: 'Teşekkürler',
        settings: ayarlar,
        sections: [
          {
            id: 's1',
            title: 'Genel',
            questions: [
              {
                id: 'q1',
                type: photo ? 'photo' : 'scale5',
                text: photo ? 'Fotoğraf yükleyin' : 'Hizmetten memnun musunuz?',
                required: true,
              },
            ],
          },
        ],
        etag: '1.0',
      },
    }),
  );
  await tamam(await api.post(`/api/surveys/${id}/publish`));
  return String(id);
}

function gonderimGovdesi(anketId: string, kisiId: string, gizlilik: 'named' | 'anonymous') {
  return {
    surveyId: anketId,
    name: 'Canlı uçtan uca',
    audience: {
      people: [kisiId],
      groups: [],
      units: [],
      withChildren: true,
      dealers: [],
      dealerMode: 'customers',
      everyone: false,
      types: [],
      excludePeople: [],
      excludeGroups: [],
    },
    channels: ['sms'],
    smsText: 'Merhaba {ad}, anketimiz: {link}',
    startAt: null,
    endAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    reminder: null,
    privacy: gizlilik,
    singleDevice: false,
    takeover: 'none',
  };
}

for (const photo of [false, true]) {
test((photo ? 'Fotoğraf' : 'Puan') + ' anket uçtan uca: oluştur, yayımla, gönder, cevapla, raporda gör', async ({
  page,
  browser,
}) => {
  // Zamanlayıcı dakikada bir tur atar; SMS kuyruğu işlenene kadar beklenir.
  test.setTimeout(240_000);
  await girisTamam(page);
  const api = page.request;
  const damga = String(Date.now()).slice(-6);
  const baslik = `Canlı Uçtan Uca ${damga}`;

  const kisiId = await kisiEkle(api, damga);
  // Tek katılımcı: isimli anket (anonim ankette rapor 5 cevaptan önce açılmaz, aşağıdaki teste bakın).
  const anketId = await anketYayimla(api, baslik, { privacy: 'named' }, photo);

  const gonderim = await tamam<{ id: string; created: number }>(
    await api.post('/api/waves', {
      headers: { 'Idempotency-Key': `live-${damga}` },
      data: gonderimGovdesi(anketId, kisiId, 'named'),
    }),
  );

  // Sahte SMS sürücüsü mesajı "gönderince" davetin token özeti yazılır; link ancak o zaman açılır.
  const davet = await davetBul(String(gonderim.id));
  const token = davetTokeni(davet.id, davet.surum);
  await expect
    .poll(async () => (await api.get(`/api/f/${token}`)).status(), {
      timeout: 150_000,
      intervals: [3_000],
    })
    .toBe(200);

  // Katılımcı: ayrı tarayıcı bağlamı (yöneticinin çerezi yok), doldurma uygulaması.
  const katilimci = await browser.newContext();
  const doldur = await katilimci.newPage();
  await doldur.goto(`http://localhost:${FILL_PORT}/${token}`);
  await doldur.getByRole('button', { name: 'Ankete Başla' }).click();
  if (photo) {
    const image = await doldur.locator('body').screenshot();
    const uploaded = doldur.waitForResponse(res => res.url().endsWith('/photos/q1'));
    await doldur.getByLabel('Fotoğraf ekle').setInputFiles({
      name: 'test.png', mimeType: 'image/png', buffer: image,
    });
    expect((await uploaded).status()).toBe(201);
    const remove = doldur.getByRole('button', {name: '1. fotoğrafı kaldır'});
    await expect(remove).toBeVisible();
    const discarded = doldur.waitForResponse(res => res.request().method() === 'DELETE' && res.url().includes('/photos/q1/'));
    await remove.click();
    expect((await discarded).status()).toBe(204);
    await expect(remove).toHaveCount(0);
    await doldur.getByLabel('Fotoğraf ekle').setInputFiles({
      name: 'again.png', mimeType: 'image/png', buffer: image,
    });
    await expect(remove).toBeVisible();
  } else {
    await doldur.getByRole('radio', { name: '4', exact: true }).click();
  }
  const ileri = doldur.getByRole('button', { name: /İleri/i });
  if (await ileri.isVisible().catch(() => false)) await ileri.click();
  await doldur.getByRole('button', { name: 'Anketi Gönder' }).click();
  await expect(doldur.getByText('Teşekkür ederiz.')).toBeVisible();
  await katilimci.close();

  const image = await raporuDogrula(page, anketId, baslik, photo);
  if (image && process.env.PHOTO_DRILL_FILE) {
    const fingerprint = await fotografOzeti(anketId, image);
    writeFileSync(process.env.PHOTO_DRILL_FILE, JSON.stringify({ anketId, baslik, fingerprint }));
  }
});
}

async function fotografOzeti(anketId: string, image: Buffer) {
  const { Client } = createRequire(join(BACKEND, 'package.json'))('pg');
  const db = new Client({ connectionString: testVeritabani() });
  await db.connect();
  try {
    const { rows } = await db.query(
      `SELECT p.id, p.response_id, p.question_id,
              encode(sha256(p.image), 'hex') AS image, encode(sha256(p.thumb), 'hex') AS thumb
         FROM resp.photos p
         JOIN resp.responses r ON r.id = p.response_id
         JOIN dist.waves w ON w.id = r.wave_id
        WHERE w.survey_id = $1 AND octet_length(p.thumb) > 0`,
      [anketId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].image).toBe(createHash('sha256').update(image).digest('hex'));
    return rows[0];
  } finally {
    await db.end();
  }
}

if (process.env.PHOTO_DRILL_RESTORE === '1') {
  test('Yedekten fotoğraf ve önizleme aynı yanıtın raporunda açılır', async ({ page }) => {
    const { anketId, baslik, fingerprint } = JSON.parse(readFileSync(process.env.PHOTO_DRILL_FILE!, 'utf8'));
    await girisTamam(page);
    const image = await raporuDogrula(page, anketId, baslik, true);
    expect(image).toBeDefined();
    expect(await fotografOzeti(anketId, image!)).toEqual(fingerprint);
  });
}

async function raporuDogrula(page: Page, anketId: string, baslik: string, photo: boolean) {
  const api = page.request;
  // Rapor: API sayıları ve panel ekranı.
  const rapor = await tamam<{
    locked: boolean;
    participation: { invited: number; completed: number } | null;
  }>(await api.get(`/api/reports/${anketId}`));
  expect(rapor.locked).toBe(false);
  expect(rapor.participation).toEqual(expect.objectContaining({ invited: 1, completed: 1 }));

  await page.goto(`/raporlar/${anketId}`);
  await expect(page.getByText(baslik).first()).toBeVisible();
  await expect(page.getByText('1/1 katılım').first()).toBeVisible();
  if (photo) {
    await page.getByText('Sorular', {exact:true}).first().click();
    const thumb = page.getByRole('img', {name:'1. fotoğrafı büyüt'});
    await expect(thumb).toBeVisible();
    await expect.poll(()=>thumb.evaluate((img: HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0);
    const reportUrl = page.url();
    const tabCount = page.context().pages().length;
    await thumb.click();
    const full = page.getByRole('img', {name:'Büyütülmüş fotoğraf'});
    await expect.poll(()=>full.evaluate((img: HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(240);
    expect(page.context().pages()).toHaveLength(tabCount);
    await expect(page).toHaveURL(reportUrl);
    await page.keyboard.press('Escape');
    await expect(full).toHaveCount(0);
    await expect(page.getByRole('button', {name:/ZIP indir/})).toHaveCount(0);
    const save = page.getByRole('button', {name:'1. fotoğrafı indir'});
    const exportRoute = '**/photos/export*';
    await page.route(exportRoute, route => route.fulfill({status:403, json:{code:'FORBIDDEN'}}));
    await save.click();
    await expect(page.getByText('İndirme tamamlanamadı.')).toBeVisible();
    await page.unroute(exportRoute);
    const download = page.waitForEvent('download', {timeout:12000});
    await save.click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('fotograf-1.webp');
    const bytes = readFileSync(await file.path());
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
    expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length);
    await expect(page).toHaveURL(reportUrl);
    return bytes;
  }
}

test('anonim ankette 5 kişinin altındaki kitleye gönderim kurulamaz', async ({ page }) => {
  await girisTamam(page);
  const api = page.request;
  const damga = String(Date.now()).slice(-6);
  const kisiId = await kisiEkle(api, `A${damga}`);
  const anketId = await anketYayimla(api, `Canlı Anonim ${damga}`, {
    privacy: 'anonymous',
    threshold: 5,
    refreshEvery: 5,
  });

  const res = await api.post('/api/waves', {
    headers: { 'Idempotency-Key': `live-anon-${damga}` },
    data: gonderimGovdesi(anketId, kisiId, 'anonymous'),
  });
  expect(res.status()).toBe(422);
  expect(await res.text()).toContain('AUDIENCE_BELOW_THRESHOLD');
});

test('şablondan oluşturulan taslağın soruları ve soru tipleri ilk açılışta görünür', async ({ page }) => {
  await girisTamam(page);
  const api = page.request;
  const name = `Canlı şablon ${Date.now()}`;
  const surveyId = await anketYayimla(api, name, { privacy: 'named' });
  await tamam(await api.post('/api/templates', { data: { surveyId, name, categoryId: null } }));

  await page.goto('/sablonlar?tur=benim');
  await page.getByRole('button', { name: `Kullan: ${name}`, exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Oluştur ve düzenle' }).click();
  await expect(page).toHaveURL(/\/anketler\/[^/]+\/duzenle$/);

  const question = page.locator('[id^="qtext-"]');
  await expect(question).toHaveCount(1);
  await expect(question).toBeVisible();
  await expect(question).toHaveValue('Hizmetten memnun musunuz?');
  await expect.poll(() => question.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeLessThanOrEqual(1);
  await expect(page.locator('.pal-item').first()).toBeVisible();
});
