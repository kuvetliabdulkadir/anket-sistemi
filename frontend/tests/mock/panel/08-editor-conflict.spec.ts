// Editör çakışması: anketi başkası kaydettiyse (409) otomatik kayıt durur, değişiklik habersiz silinmez.
// "Başkası kaydetti" sahte API'ye sayfa içinden doğrudan PUT atılarak taklit edilir (etag değişir).
import { expect, test, type Page } from '@playwright/test';
import { PANEL_URL, mockBranding, setMockSession } from '../../helpers/mock-helpers';

/** Sunucudaki taslağı başka biri kaydetmiş gibi değiştirir (başlık yeni değer, etag yenilenir) */
async function baskasiKaydetsin(page: Page, title: string) {
  const id = page.url().match(/\/anketler\/([^/]+)\/duzenle/)![1];
  const durum = await page.evaluate(
    async ({ id, title }) => {
      const s = await (await fetch(`/api/surveys/${id}`)).json();
      const r = await fetch(`/api/surveys/${id}/draft`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...s, title, etag: s.etag }),
      });
      return r.status;
    },
    { id, title },
  );
  expect(durum).toBe(200);
}

test.describe('08 · Editör çakışması', () => {
  test.beforeEach(async ({ page }) => {
    await mockBranding(page); // logo isteği ağa çıkmasın (konsolda bağlantı hatası olmasın)
    await setMockSession(page, { role: 'admin' });
  });

  test('başkası kaydedince pencere çıkar; "Benimkini kaydet" ve "Son hali yükle" çalışır', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto(`${PANEL_URL}/anketler`);
    await page.getByRole('button', { name: /Yeni anket/i }).click();
    const yeni = page.getByRole('dialog');
    await yeni.locator('.source-card').first().click();
    await yeni.locator('#ns-title').fill('Çakışma Anketi');
    await yeni.getByRole('button', { name: /Oluştur/i }).click();
    await page.waitForURL(/\/anketler\/[^/]+\/duzenle/, { timeout: 15_000 });

    const baslik = page.locator('input.ed-title');
    const pencere = page.getByRole('dialog', { name: /başka yerde değiştirildi/i });
    // Editör kodu ihtiyaç anında yüklenir: taslak ekrana gelmeden "başkası kaydetti" taklidi yapılmaz
    await expect(baslik).toHaveValue('Çakışma Anketi', { timeout: 15_000 });

    await test.step('Benimkini yine de kaydet: buradaki hal sunucuya yazılır', async () => {
      await baskasiKaydetsin(page, 'Öbür Taraf 1');
      await baslik.fill('Benim Başlığım');
      await expect(pencere).toBeVisible({ timeout: 10_000 });
      await pencere.getByRole('button', { name: /Benimkini yine de kaydet/i }).click();
      await expect(pencere).toBeHidden();
      await expect(page.locator('.ed-save')).toContainText(/Kaydedildi/, { timeout: 10_000 });
      await expect(baslik).toHaveValue('Benim Başlığım');
    });

    await test.step('Pencere kapatılırsa uyarı şeritte kalır; Son hali yükle öbür tarafın halini getirir', async () => {
      await baskasiKaydetsin(page, 'Öbür Taraf 2');
      await baslik.fill('Kaybolacak Başlık');
      await expect(pencere).toBeVisible({ timeout: 10_000 });
      await page.keyboard.press('Escape');
      const serit = page.locator('.ed-banner.is-warn');
      await expect(serit).toBeVisible();
      await serit.getByRole('button', { name: /Son hali yükle/i }).click();
      await expect(baslik).toHaveValue('Öbür Taraf 2', { timeout: 10_000 });
      await expect(serit).toBeHidden();
    });
  });
});
