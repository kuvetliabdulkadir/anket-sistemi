import { expect, test } from '@playwright/test';
import { PANEL_URL, setMockSession } from '../../helpers/mock-helpers';

test('mock panel açılışında marka isteğini MSW karşılar', async ({ page }) => {
  await setMockSession(page, { role: 'admin' });
  const request = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/branding');
  await page.goto(PANEL_URL + '/anketler');
  const response = await request;
  expect(response.fromServiceWorker()).toBe(true);
  expect(response.status()).toBe(200);
});

test('Sayfa geçişlerinde ve önbellekteki sayfaya dönüşte amblem görünür', async ({ page }) => {
  await setMockSession(page, { role: 'admin' });
  await page.route('**/api/branding', (route) =>
    route.fulfill({ json: { companyName: 'Özbağ', hasLogo: false } }));
  await page.goto(PANEL_URL + '/ayarlar/saklama');
  await expect(page.locator('#ret-people')).toBeVisible();

  // Bir kez çizilmiş İçerik sayfasına dönüşte de amblemi yakala.
  for (const path of ['/anketler', '/ayarlar', '/anketler']) {
    await page.locator(`nav.sidebar a[href="${path}"]`).click();
    await expect(page.locator('.page-loading .brand-logo svg:visible').first()).toBeVisible({ timeout: 2000 });
    await expect(page.locator('.page-loading:visible')).toHaveCount(0);
    await expect(page.locator('main h1').first()).toBeVisible();
  }
});

// Tam sayfa yüklemesi, önceki ekranın CSS'inin hatayı gizlemesini önler.
test('Doğrudan açılan panel ekranlarında ortak bileşenlerin düzeni korunur', async ({ page }) => {
  await setMockSession(page, { role: 'admin' });
  for (const [path, selector] of [
    ['/anketler', '.seg'],
    ['/kisiler/ice-aktar', '.back-link'],
    ['/birimler/ice-aktar', '.back-link'],
    ['/yoneticiler/paketler', '.page-head__acts'],
  ] as const) {
    await page.goto(PANEL_URL + path);
    const item = page.locator(selector).first();
    await expect(item, path).toBeVisible();
    await expect.soft(item, path).toHaveCSS('display', /^(inline-)?flex$/);
  }
});
