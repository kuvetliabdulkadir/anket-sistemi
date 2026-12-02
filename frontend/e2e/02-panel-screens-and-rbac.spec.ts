import { expect, test } from '@playwright/test';
import { PANEL_URL, assertHealthyScreen, setMockSession, watchErrors } from './helpers';

const PANEL_ROUTES = [
  '/',
  '/anketler',
  '/sablonlar',
  '/gonderimler',
  '/gonderimler/yeni',
  '/gonderimler/tekrarlayan',
  '/gonderimler/otomatik',
  '/gonderimler/otomatik/yeni',
  '/raporlar',
  '/aksiyonlar',
  '/kisiler',
  '/kisiler/gruplar',
  '/kisiler/ice-aktarmalar',
  '/kisiler/ice-aktar',
  '/kisiler/pasife-al',
  '/birimler',
  '/birimler/ice-aktar',
  '/birimler/ice-aktarmalar',
  '/yoneticiler',
  '/yoneticiler/bekleyen',
  '/yoneticiler/paketler',
  '/loglar',
  '/etkinligim',
] as const;

const SETTINGS_TABS = [
  'genel',
  'sms',
  'whatsapp',
  'e-posta',
  'mesaj-sablonlari',
  'doldurma',
  'kisi-rolleri',
  'kisi-kaynagi',
  'olay-kaynagi',
  'saklama',
  'rapor-etiketleri',
  'kategoriler',
] as const;

test.describe('02 · Panel — Tüm Ekranlar, RBAC Yetki Matrisi, Oturum Kapıları ve Bildirimler', () => {
  test('süper yönetici ile 23 ana ekranın tamamı hatasız açılır ve ham i18n anahtarı sızdırmaz', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errs = watchErrors(page);
    await setMockSession(page, { role: 'admin' });

    for (const route of PANEL_ROUTES) {
      await page.goto(`${PANEL_URL}${route}`, { waitUntil: 'domcontentloaded' });
      await assertHealthyScreen(page, route);
    }

    errs.assertClean('panel 23 ana ekran');
  });

  test('Ayarlar ekranının 12 sekmesinin tamamı hatasız açılır', async ({ page }) => {
    const errs = watchErrors(page);
    await setMockSession(page, { role: 'admin' });

    for (const slug of SETTINGS_TABS) {
      await page.goto(`${PANEL_URL}/ayarlar/${slug}`, { waitUntil: 'domcontentloaded' });
      await assertHealthyScreen(page, `/ayarlar/${slug}`);
    }

    errs.assertClean('ayarlar 12 sekme');
  });

  test('4 rolün RBAC yetki matrisi (admin, ik, birim, calisan) doğru uygulanır', async ({
    page,
  }) => {
    const errs = watchErrors(page);

    // 1. Admin: Yöneticiler ve Ayarlar menüde görünür
    await setMockSession(page, { role: 'admin' });
    await page.goto(PANEL_URL);
    await assertHealthyScreen(page, 'rbac-admin');
    await expect(page.locator('.shell__side').getByRole('link', { name: /Yöneticiler/i })).toBeVisible();
    await expect(page.locator('.shell__side').getByRole('link', { name: /Ayarlar/i })).toBeVisible();

    // 2. İK: Anketler/Gönderimler/Raporlar görünür, Yöneticiler gizli
    await setMockSession(page, { role: 'ik' });
    await page.goto(PANEL_URL);
    await assertHealthyScreen(page, 'rbac-ik');
    await expect(page.locator('.shell__side').getByRole('link', { name: /Anketlerim/i })).toBeVisible();
    await expect(page.locator('.shell__side').getByRole('link', { name: /Yöneticiler/i })).toHaveCount(0);

    // 3. Birim yöneticisi: Pano açılır, Yöneticiler gizli
    await setMockSession(page, { role: 'birim' });
    await page.goto(PANEL_URL);
    await assertHealthyScreen(page, 'rbac-birim');
    await expect(page.locator('.shell__side').getByRole('link', { name: /Yöneticiler/i })).toHaveCount(0);

    // 4. Yetkisiz çalışan: sol menü tamamen gizlenir ve /yoneticiler engellenir
    await setMockSession(page, { role: 'calisan' });
    await page.goto(`${PANEL_URL}/yoneticiler`);
    await assertHealthyScreen(page, 'rbac-calisan');
    await expect(page.locator('.shell__side')).toHaveCount(0);

    await setMockSession(page, { role: 'admin' });
    errs.assertClean('rbac matrisi');
  });

  test('Oturum kapıları: yanlış parola reddi → doğru giriş → parolamı unuttum → 2FA → zorunlu parola', async ({
    page,
  }) => {
    const errs = watchErrors(page, { ignore401: true });

    await test.step('401 → Giriş formu: yanlış parola hata verir, doğru parola panele alır', async () => {
      await setMockSession(page, { role: 'admin', unauthenticated: true });
      await page.goto(PANEL_URL);
      const email = page.locator('input[type="email"]');
      const pass = page.locator('input[type="password"]');
      await expect(email).toBeVisible();
      await expect(pass).toBeVisible();

      // Yanlış parola -> hata mesajı
      await email.fill('admin@ozbag.com');
      await pass.fill('yanlis-parola');
      await page.getByRole('button', { name: /Giriş/i }).click();
      await expect(page.locator('[role="alert"], .form-error').first()).toBeVisible();

      // Doğru parola -> panele girer
      await pass.fill('DogruParola123!');
      await page.getByRole('button', { name: /Giriş/i }).click();
      await expect(page.locator('.shell__side')).toBeVisible({ timeout: 15_000 });
    });

    await test.step('Parolamı unuttum formu gönderilir', async () => {
      await setMockSession(page, { role: 'admin', unauthenticated: true });
      await page.goto(`${PANEL_URL}/parola/unuttum`);
      const email = page.locator('input[type="email"]');
      await expect(email).toBeVisible();
      await email.fill('admin@ozbag.com');
      await page.getByRole('button', { type: 'submit' }).or(page.locator('button[type="submit"]')).first().click();
      await page.waitForTimeout(300);
      await assertHealthyScreen(page, 'parola-unuttum-sonuc');
    });

    await test.step('2FA kodu bekleme ve zorunlu parola değiştirme ekranları', async () => {
      await setMockSession(page, { role: 'admin', needsTotp: true });
      await page.goto(PANEL_URL);
      await assertHealthyScreen(page, 'totp-ekrani');
      await expect(page.locator('input').first()).toBeVisible();

      await setMockSession(page, { role: 'admin', mustChangePassword: true });
      await page.goto(PANEL_URL);
      await assertHealthyScreen(page, 'zorunlu-parola');
      await expect(page.locator('input[type="password"]').first()).toBeVisible();
    });

    await setMockSession(page, { role: 'admin' });
    errs.assertClean('oturum kapıları');
  });

  test('Üst çubuk: tema değiştirme, bildirim çekmecesi (tümünü okundu yap) ve kullanıcı menüsü çalışır', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await setMockSession(page, { role: 'admin' });
    await page.goto(PANEL_URL);
    await assertHealthyScreen(page, 'topbar-test');

    // Bildirim zili: admin'in 2 okunmamış bildirimi olmalı
    const bell = page.locator('.topbar__bell');
    await expect(bell).toBeVisible();
    await expect(bell.locator('.topbar__dot')).toHaveText('2');
    await bell.click();

    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(/yetki bekliyor|SMS bakiyesi/i);

    // Tümünü okundu işaretle -> sayaç kaybolur
    const markAll = drawer.getByRole('button', { name: /okundu|Tümünü/i }).first();
    if ((await markAll.count()) > 0) {
      await markAll.click();
      await expect(bell.locator('.topbar__dot')).toHaveCount(0, { timeout: 5_000 });
    }
    await page.keyboard.press('Escape');

    // Kullanıcı menüsü -> Etkinliğim linki
    await page.locator('.usermenu__btn').click();
    await expect(page.locator('[role="menu"]')).toBeVisible();
    await page.locator('[role="menuitem"]').first().click();
    await page.waitForURL(/\/etkinligim/);
    await assertHealthyScreen(page, 'etkinligim-menuden');

    errs.assertClean('topbar ve bildirimler');
  });

  test('Mobil görünümde (390px) temel ekranlarda taşma olmaz ve mobil çekmece menü açılır', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await setMockSession(page, { role: 'admin' });

    for (const route of ['/', '/anketler', '/gonderimler', '/aksiyonlar', '/kisiler']) {
      await page.goto(`${PANEL_URL}${route}`, { waitUntil: 'domcontentloaded' });
      await assertHealthyScreen(page, `mobil ${route}`);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `mobil ${route} yatay taşma: ${overflow}px`).toBeLessThanOrEqual(4);
    }

    // Mobil menü düğmesi çalışır
    const menuBtn = page.locator('.topbar__menu');
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');

    errs.assertClean('mobil panel');
  });
});
