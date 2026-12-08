// Gerçek backend + test veritabanı: giriş, oturum, yetki ve kurumun kendi verisi.
// Veri backend-nest/src/db/seeds/seed-e2e-live.ts ile kurulur (playwright.live.config.ts).
import { expect, test, type Page } from '@playwright/test';

const ADMIN = 'e2e-live-admin@ozbag.local';
const IZINSIZ = 'e2e-live-izinsiz@ozbag.local';
const PAROLA = 'E2eCanli12345';

async function girisYap(page: Page, email: string, parola = PAROLA) {
  await page.goto('/');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(parola);
  await page.getByRole('button', { name: 'Giriş yap' }).click();
}

/** Giriş yapar ve panelin açılmasını bekler. */
async function girisTamam(page: Page, email: string) {
  await girisYap(page, email);
  await expect(page.locator('#login-email')).toHaveCount(0);
}

test('yanlış parola hata gösterir, oturum açılmaz', async ({ page }) => {
  await girisYap(page, ADMIN, 'YanlisParola1');
  await expect(page.getByText('E-posta veya parola yanlış.')).toBeVisible();
  const me = await page.request.get('/api/me');
  expect(me.status()).toBe(401);
});

test('doğru parolayla giriş, çerezli oturum ve çıkış', async ({ page }) => {
  await girisYap(page, ADMIN);
  await expect(page.locator('#login-email')).toHaveCount(0);
  const me = await page.request.get('/api/me');
  expect(me.status()).toBe(200);
  const ben = await me.json();
  expect(ben.name).toBe('Canlı Yönetici');
  expect(ben.isAdmin).toBe(true);

  await page.request.post('/api/auth/logout');
  expect((await page.request.get('/api/me')).status()).toBe(401);
});

test('kişiler ekranı kurumun gerçek kaydını listeler', async ({ page }) => {
  await girisTamam(page, ADMIN);
  await page.goto('/kisiler');
  await expect(page.getByText('Denemeci').first()).toBeVisible();
});

test('izni olmayan kullanıcı kişiler ekranını göremez, API 403 döner', async ({ page }) => {
  await girisYap(page, IZINSIZ);
  await expect(page.locator('#login-email')).toHaveCount(0);
  await page.goto('/kisiler');
  await expect(page.getByText('Bu sayfayı görme yetkiniz yok')).toBeVisible();
  expect((await page.request.get('/api/people')).status()).toBe(403);
});
