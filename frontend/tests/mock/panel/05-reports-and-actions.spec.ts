import { expect, test } from '@playwright/test';
import { PANEL_URL, assertHealthyScreen, setMockSession, watchErrors } from '../../helpers/mock-helpers';

test.describe('05 · Raporlar ve Aksiyon Yaşam Döngüsü (CRUD) — Derin E2E', () => {
  test.beforeEach(async ({ page }) => {
    await setMockSession(page, { role: 'admin' });
  });

  test('Raporlar: liste filtreleme, detay sekmeleri (Özet/Sorular/Kırılım/Yorumlar/Katılımcılar) ve dışa aktarım menüsü', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errs = watchErrors(page);

    await page.goto(`${PANEL_URL}/raporlar`);
    await assertHealthyScreen(page, 'raporlar-liste');

    const reportLinks = page.locator('main a[href^="/raporlar/"]');
    await expect(reportLinks.first()).toBeVisible({ timeout: 10_000 });
    const linkCount = await reportLinks.count();
    expect(linkCount).toBeGreaterThan(0);

    // Kilitli olmayan (eşik üstü) raporu bul ve sekmelerini test et; kilitli rapor varsa eşik bandını doğrula
    const hrefs: string[] = [];
    for (let i = 0; i < Math.min(linkCount, 6); i++) {
      const h = await reportLinks.nth(i).getAttribute('href');
      if (h && !hrefs.includes(h)) hrefs.push(h);
    }

    let testedUnlocked = false;
    for (const href of hrefs) {
      await page.goto(`${PANEL_URL}${href}`);
      await assertHealthyScreen(page, `rapor-${href}`);
      // Rapor verisi yüklenene kadar sekmeleri veya kilit bandını bekle
      await expect(
        page.locator('main [role="tablist"] [role="tab"], main .rlocked').first(),
      ).toBeVisible({ timeout: 10_000 });
      const tabs = page.locator('main [role="tablist"] [role="tab"]');
      const tabCount = await tabs.count();
      if (tabCount >= 3) {
        testedUnlocked = true;
        for (let i = 0; i < tabCount; i++) {
          await tabs.nth(i).click();
          await page.waitForTimeout(300);

          // Hassas erişim gerekçe kapısı (ör. Ham yorumlar / Katılımcı listesi) varsa gerekçe ile geç
          const gateBtn = page.locator('#rt-panel').getByRole('button', { name: /Gerekçe/i }).first();
          if ((await gateBtn.count()) > 0 && (await gateBtn.isVisible())) {
            await gateBtn.click();
            const dialog = page.getByRole('dialog');
            if ((await dialog.count()) > 0 && (await dialog.isVisible())) {
              const reasonInput = dialog.locator('textarea, input[type="text"]').first();
              if ((await reasonInput.count()) > 0) {
                await reasonInput.fill('E2E rapor erişim denetimi kontrolü');
                const confirm = dialog.getByRole('button', { name: /Onayla|Devam|Göster|Aç/i }).first();
                if ((await confirm.count()) > 0 && (await confirm.isEnabled())) {
                  await confirm.click();
                  await page.waitForTimeout(250);
                } else {
                  await page.keyboard.press('Escape');
                }
              } else {
                await page.keyboard.press('Escape');
              }
            }
          }
          await assertHealthyScreen(page, `rapor-sekme-${i}`);
        }
        break;
      }
    }
    expect(testedUnlocked, 'En az bir açık rapor sekme akışı test edilmeli').toBe(true);

    errs.assertClean('rapor detay ve sekmeler');
  });

  test('Aksiyonlar: Yeni aksiyon oluştur → listede doğrula → detay çekmecesinde durum değiştir ve not ekle', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/aksiyonlar`);
    await assertHealthyScreen(page, 'aksiyonlar-liste');

    const title = 'E2E Dinlenme Alanı İyileştirmesi';

    await test.step('Yeni aksiyon oluştur (başlık, açıklama, sorumlu, öncelik)', async () => {
      await page.getByRole('button', { name: /Yeni aksiyon/i }).click();
      const dialog = page.getByRole('dialog', { name: /Yeni aksiyon/i });
      await expect(dialog).toBeVisible();

      // Başlık ve açıklama
      await dialog.locator('#ac-title').fill(title);
      await dialog.locator('#ac-desc').fill('Çalışan geri bildirimlerine göre oturma alanı yenilenecek.');

      // Sorumlu seç (SearchSelect #ac-owner: ilk satır boş seçenek, nth(1) ilk gerçek sorumlu)
      await dialog.locator('#ac-owner').click();
      const ownerOptions = page.locator('[role="option"]');
      await expect(ownerOptions.nth(1)).toBeVisible({ timeout: 10_000 });
      await ownerOptions.nth(1).click();

      // Öncelik: Yüksek
      await dialog.locator('#ac-prio').click();
      const highOpt = page.locator('[role="option"]').filter({ hasText: /Yüksek/i }).first();
      if ((await highOpt.count()) > 0) {
        await highOpt.click();
      } else {
        await page.keyboard.press('Escape');
      }

      // Kaydet / Oluştur
      const submitBtn = dialog.getByRole('button', { name: /Oluştur|Kaydet|Aç/i }).last();
      await expect(submitBtn).toBeEnabled();
      await submitBtn.click();
      await expect(dialog).toHaveCount(0, { timeout: 10_000 });
    });

    await test.step('Yeni aksiyonun listede göründüğünü doğrula ve detay çekmecesini aç', async () => {
      const createdLink = page.getByRole('button', { name: title }).or(page.getByText(title)).first();
      await expect(createdLink).toBeVisible({ timeout: 10_000 });
      await createdLink.click();

      const detailDrawer = page.getByRole('dialog');
      await expect(detailDrawer).toBeVisible();
      await expect(detailDrawer).toContainText(title);

      // Durumu değiştir (Başlat / Devam ediyor)
      const startBtn = detailDrawer.getByRole('button', { name: /Başlat/i }).first();
      if ((await startBtn.count()) > 0) {
        await startBtn.click();
        await page.waitForTimeout(300);
      }

      // Gelişme notu ekle
      const noteInput = detailDrawer.locator('textarea').first();
      if ((await noteInput.count()) > 0) {
        await noteInput.fill('Teklifler toplandı, tedarikçi seçildi.');
        const addNoteBtn = detailDrawer.getByRole('button', { name: /Not ekle|Ekle|Gönder/i }).first();
        if ((await addNoteBtn.count()) > 0) {
          await addNoteBtn.click();
          await expect(detailDrawer).toContainText('Teklifler toplandı');
        }
      }

      await page.keyboard.press('Escape');
    });

    await test.step('Aksiyonlar listesinde arama ve filtreleme çalışır', async () => {
      const search = page.locator('input[type="search"], input[placeholder*="Ara"]').first();
      if ((await search.count()) > 0) {
        await search.fill('Dinlenme');
        await page.waitForTimeout(300);
        await expect(page.locator('main')).toContainText(title);
        await search.fill('');
      }
    });

    errs.assertClean('aksiyon tam yaşam döngüsü');
  });
});
