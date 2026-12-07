import { expect, test } from '@playwright/test';
import { PANEL_URL, setMockSession } from './helpers';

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
