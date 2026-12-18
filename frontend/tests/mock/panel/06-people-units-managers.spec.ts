import { expect, test } from '@playwright/test';
import { PANEL_URL, assertHealthyScreen, setMockSession, watchErrors } from '../../helpers/mock-helpers';

test.describe('06 · Kişiler, Gruplar, Birimler, Yöneticiler ve Denetim Logları — Derin E2E', () => {
  test.beforeEach(async ({ page }) => {
    await setMockSession(page, { role: 'admin' });
  });

  test('Kişiler tablosu masaüstünde işlem menüsüyle birlikte sığar', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`${PANEL_URL}/kisiler`);
    const table = page.locator('.people-table');
    const row = table.locator('tbody tr').first();
    await expect(row).toBeVisible();
    for (const width of [1600, 1440, 1366, 1280, 1024, 1000]) {
      await page.setViewportSize({ width, height: 900 });
      if (width >= 1366) {
        const name = await row.locator('td').nth(1).boundingBox();
        expect(name!.width).toBeGreaterThan(140);
      }
      if (process.env.CAPTURE_PEOPLE) {
        const r = (await table.boundingBox())!;
        await page.screenshot({ path: '../docs/kisiler-' + width + '.png', clip: { ...r, height: 330 } });
      }
      expect(await table.evaluate(el => el.scrollWidth - el.clientWidth), String(width)).toBeLessThanOrEqual(1);
      const menu = row.locator('button[aria-haspopup=menu]');
      await expect(menu).toBeInViewport({ ratio: 1 });
    }
  });

  test('Kişiler: arama, yeni kişi ekleme (Türkçe ad düzeltme + iletişim izni) ve kişi çekmecesi', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/kisiler`);
    await assertHealthyScreen(page, 'kisiler-liste');

    // Arama kutusu
    const search = page.locator('input[type="search"], input[placeholder*="Ara"]').first();
    if ((await search.count()) > 0) {
      await search.fill('Ayşe');
      await page.waitForTimeout(300);
      await search.fill('');
      await page.waitForTimeout(250);
    }

    // Kişi ekle çekmecesini aç
    await page.getByRole('button', { name: /Kişi ekle|Yeni kişi/i }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();

    await drawer.locator('#pf-first').fill('zeynep');
    await drawer.locator('#pf-last').fill('karaca');
    // Türkçe büyük/küçük harf düzeltme önizlemesi görünmeli
    await expect(drawer).toContainText('Zeynep Karaca');

    await drawer.locator('#pf-phone').fill('+90 555 123 45 67');
    await drawer.locator('#pf-email').fill('zeynep.karaca@ozbag.com');
    await drawer.locator('#pf-ref').fill('SIC-9988');

    // Birim seç (UnitSelect #pf-unit)
    await drawer.locator('#pf-unit').click();
    const unitOpt = page.locator('[role="option"], .us-opt').first();
    if ((await unitOpt.count()) > 0) {
      await unitOpt.click();
    } else {
      await page.keyboard.press('Escape');
    }

    const saveBtn = drawer.getByRole('button', { name: /Kaydet|Ekle|Oluştur/i }).last();
    if (await saveBtn.isEnabled()) {
      await saveBtn.click();
      await page.waitForTimeout(400);
    }
    if (await drawer.isVisible()) {
      await page.keyboard.press('Escape');
    }

    // Listeden bir kişinin detay çekmecesini aç
    const firstPerson = page.locator('main table tbody button.table__link, main table tbody button.link-btn').first();
    if ((await firstPerson.count()) > 0) {
      await firstPerson.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    errs.assertClean('kişiler CRUD ve detay');
  });

  test('Kişi grupları, içe aktarma ve pasife alma ekranları çalışır', async ({ page }) => {
    const errs = watchErrors(page);

    // Gruplar
    await page.goto(`${PANEL_URL}/kisiler/gruplar`);
    await assertHealthyScreen(page, 'kisiler-gruplar');

    // Mevcut bir grubun çekmecesini aç
    const firstGroup = page.locator('main table tbody button.table__link').first();
    if ((await firstGroup.count()) > 0) {
      await firstGroup.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    // Yeni grup oluşturma çekmecesini aç
    const createGroupBtn = page.getByRole('button', { name: /Grup oluştur|Yeni grup/i }).first();
    if ((await createGroupBtn.count()) > 0) {
      await createGroupBtn.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    // İçe aktarma geçmişi, içe aktarma sihirbazı, pasife alma sihirbazı
    await page.goto(`${PANEL_URL}/kisiler/ice-aktarmalar`);
    await assertHealthyScreen(page, 'kisiler-ice-aktarmalar');
    await page.goto(`${PANEL_URL}/kisiler/ice-aktar`);
    await assertHealthyScreen(page, 'kisiler-ice-aktar');
    await page.goto(`${PANEL_URL}/kisiler/pasife-al`);
    await assertHealthyScreen(page, 'kisiler-pasife-al');

    errs.assertClean('gruplar ve içe aktarma');
  });

  test('Birimler: ağaç seçimi, birim türleri penceresi ve yeni birim ekleme çekmecesi', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/birimler`);
    await assertHealthyScreen(page, 'birimler');

    // Birim türleri modalı
    const typesBtn = page.getByRole('button', { name: /Birim tür|Türler/i }).first();
    if ((await typesBtn.count()) > 0) {
      await typesBtn.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    // Yeni birim ekleme çekmecesi
    const addUnitBtn = page.getByRole('button', { name: /Birim ekle|Yeni birim/i }).first();
    if ((await addUnitBtn.count()) > 0) {
      await addUnitBtn.click();
      const drawer = page.getByRole('dialog');
      await expect(drawer).toBeVisible();
      await page.keyboard.press('Escape');
    }

    errs.assertClean('birimler etkileşimi');
  });

  test('Yöneticiler: liste, yönetici detay sekmeleri (Genel/Kapsam/Yetkiler), yetki paketleri ve bekleyenler', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/yoneticiler`);
    await assertHealthyScreen(page, 'yoneticiler-liste');

    // Yeni yönetici ekle modalı
    const addMgr = page.getByRole('button', { name: /Yönetici ekle|Yeni yönetici/i }).first();
    if ((await addMgr.count()) > 0) {
      await addMgr.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    // İlk yöneticinin detayına gir ve sekmeleri gez
    const firstMgr = page
      .locator('main a[href^="/yoneticiler/"]')
      .filter({ hasNotText: /Bekleyen|Paket/i })
      .first();
    if ((await firstMgr.count()) > 0) {
      const href = await firstMgr.getAttribute('href');
      await firstMgr.click();
      // Sayfa kodu yüklenene kadar liste ekranda kalır; sekmeleri yeni sayfa gelince say
      await expect(page.locator(`main a[href="${href}"]`)).toHaveCount(0, { timeout: 15_000 });
      await assertHealthyScreen(page, 'yonetici-detay');
      const tabs = page.locator('main [role="tab"]');
      const count = await tabs.count();
      for (let i = 0; i < count; i++) {
        await tabs.nth(i).click();
        await page.waitForTimeout(150);
      }
    }

    // Yetki paketleri + yeni paket modalı
    await page.goto(`${PANEL_URL}/yoneticiler/paketler`);
    await assertHealthyScreen(page, 'yoneticiler-paketler');
    const addPkg = page.getByRole('button', { name: /Paket oluştur|Yeni paket/i }).first();
    if ((await addPkg.count()) > 0) {
      await addPkg.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    // Bekleyen kullanıcılar
    await page.goto(`${PANEL_URL}/yoneticiler/bekleyen`);
    await assertHealthyScreen(page, 'yoneticiler-bekleyen');

    errs.assertClean('yöneticiler ve paketler');
  });

  test('Denetim logları: filtreleme ve log detay çekmecesi açılır', async ({ page }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/loglar`);
    await assertHealthyScreen(page, 'loglar');

    const firstRow = page.locator('main table tbody tr').first();
    if ((await firstRow.count()) > 0) {
      await firstRow.click();
      await page.waitForTimeout(250);
      const dialog = page.getByRole('dialog');
      if ((await dialog.count()) > 0 && (await dialog.isVisible())) {
        await page.keyboard.press('Escape');
      }
    }

    errs.assertClean('denetim logları');
  });

  test('Kişi kartında kanal engeli görünür ve kaldırılır; izin anahtarı ayrı kalır', async ({ page }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/kisiler`);
    await page.locator('.people-table tbody tr').first().locator('.table__link').click();
    const kart = page.locator('.pform__consent');
    await expect(kart).toContainText("Numara WhatsApp'ta yok");
    await expect(kart).toContainText('tarihinde kendiliğinden kalkar');
    await expect(kart).toContainText('İzin anahtarı engeli kaldırmaz');
    await kart.getByRole('button', { name: 'Engeli kaldır' }).click();
    await expect(page.getByText('Engel kaldırıldı', { exact: false })).toBeVisible();
    await expect(kart).not.toContainText("Numara WhatsApp'ta yok");
    errs.assertClean('kanal engeli');
  });
});
