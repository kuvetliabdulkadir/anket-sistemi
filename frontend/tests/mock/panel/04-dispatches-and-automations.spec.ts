import { expect, test } from '@playwright/test';
import { PANEL_URL, assertHealthyScreen, setMockSession, watchErrors } from '../../helpers/mock-helpers';

test.describe('04 · Gönderim Sihirbazı, Tekrarlayan ve Otomatik Kurallar — Derin E2E', () => {
  test.beforeEach(async ({ page }) => {
    await setMockSession(page, { role: 'admin' });
  });

  test('Gönderim sihirbazı (5 adım): doğrulama → anket → hedef kitle → kanal → zamanlama → özet → başlatma', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errs = watchErrors(page);
    // Yayındaki örnek anketler İK kullanıcısına ait olduğu için İK rolüyle tam 5 adımlı sihirbaz testi
    await setMockSession(page, { role: 'ik' });

    await page.goto(`${PANEL_URL}/gonderimler/yeni`);
    await assertHealthyScreen(page, 'sihirbaz-adim1');

    await test.step('Adım 1 (Anket): boşken Devam basılırsa hata çıkar, sonra yayındaki anket seçilir', async () => {
      await page.getByRole('button', { name: /Devam/i }).click();
      await expect(page.locator('.ui-field__error, .form-error').first()).toBeVisible();

      // Custom searchable Select: #wz-survey düğmesine tıkla ve ilk yayındaki (taslak olmayan) anketi seç
      const selectTrigger = page.locator('#wz-survey');
      await selectTrigger.click();
      const options = page.locator('[role="option"]');
      const optCount = await options.count();
      expect(optCount).toBeGreaterThan(0);

      let picked = false;
      for (let i = 0; i < optCount; i++) {
        const text = (await options.nth(i).innerText()).trim();
        if (text && !/Seç|Taslak/i.test(text)) {
          await options.nth(i).click();
          picked = true;
          break;
        }
      }
      expect(picked, 'Yayında anket seçilemedi').toBe(true);

      // Gönderim adı dolu gelir; özelleştir
      const nameInput = page.locator('#wz-name');
      await expect(nameInput).toBeEnabled();
      await nameInput.fill('E2E Tam Akış Gönderimi');
      await page.getByRole('button', { name: /Devam/i }).click();
    });

    await test.step('Adım 2 (Hedef kitle): kitle sekmelerini gez ve "Herkes" seç', async () => {
      await expect(page.locator('#wz-h2')).toBeVisible();
      // Kişiler sekmesi önde açılır: tek tek seçim, seçilenler listesi ve listeden çıkarma
      await expect(page.locator('#wz-tab-people')).toHaveAttribute('aria-selected', 'true');
      const kisiler = page.locator('.wz-people');
      await expect(kisiler.getByText(/Henüz kişi seçilmedi/)).toBeVisible();
      const ilkKisi = kisiler.locator('tbody input[type="checkbox"]').first();
      await expect(ilkKisi).toBeVisible();
      // Sayaç hep görünür; sonuçlar 50'şer, "Daha fazla yükle" ile devamı gelir
      await expect(kisiler.locator('.wz-limit')).toHaveText('0 / 5.000');
      await expect(kisiler.locator('tbody tr')).toHaveCount(50);
      await kisiler.getByRole('button', { name: 'Daha fazla yükle' }).click();
      await expect(kisiler.locator('tbody tr')).toHaveCount(100);
      await ilkKisi.check();
      await expect(kisiler.getByText('Seçilen kişiler (1)')).toBeVisible();
      await expect(kisiler.locator('.wz-limit')).toHaveText('1 / 5.000');
      // Arama değişince seçim korunur
      await kisiler.locator('input[type="search"]').fill('zzzz-yok');
      await expect(kisiler.getByText('Aramaya uyan kişi yok.')).toBeVisible();
      await expect(kisiler.getByText('Seçilen kişiler (1)')).toBeVisible();
      await kisiler.locator('input[type="search"]').fill('');
      await kisiler.locator('.selist__remove').first().click();
      await expect(kisiler.getByText('Seçilen kişiler (0)')).toBeVisible();
      await expect(ilkKisi).not.toBeChecked();
      // Başlıktaki kutu listelenenlerin hepsini seçer ve bırakır
      await kisiler.locator('thead input[type="checkbox"]').check();
      await expect(kisiler.locator('.selist__item').first()).toBeVisible();
      await kisiler.locator('thead input[type="checkbox"]').uncheck();
      await expect(kisiler.getByText('Seçilen kişiler (0)')).toBeVisible();
      // Sekmeler arasında gez: Gruplar -> Herkes
      await page.locator('#wz-tab-groups').click();
      await page.locator('#wz-tab-everyone').click();
      await page.locator('.wz-everyone input[type="checkbox"]').check();

      // Özet panelinde kişi sayısının hesaplanmasını bekle
      await page.waitForTimeout(500);
      await page.getByRole('button', { name: /Devam/i }).click();
    });

    await test.step('Adım 3 (Kanal & Mesaj): kanal seçenekleri görünür ve sonraki adıma geçilir', async () => {
      await expect(page.locator('#wz-h3, .wz-main h2').first()).toBeVisible();
      // İK rolünde yalnız SMS izni var: SMS seçili gelir; WhatsApp ve e-posta görünür ama seçilemez, sebebi yazılır
      const kart = (ad: string) => page.locator('.wz-chcard').filter({ hasText: ad });
      await expect(kart('SMS').locator('input')).toBeChecked();
      for (const ad of ['WhatsApp', 'E-posta']) {
        await expect(kart(ad).locator('input')).toBeDisabled();
        await expect(kart(ad).locator('input')).not.toBeChecked();
        await expect(kart(ad)).toContainText('Bu kanaldan gönderim yetkiniz bulunmuyor.');
      }
      await page.getByRole('button', { name: /Devam/i }).click();
    });

    await test.step('Adım 4 (Zamanlama & Gizlilik): varsayılan tarih/gizlilik ile özete geç', async () => {
      await expect(page.locator('#wz-h4, .wz-main h2').first()).toBeVisible();
      await page.getByRole('button', { name: /Devam/i }).click();
    });

    await test.step('Adım 5 (Özet ve Onay): anonim onay kutusu → Başlat → Onay penceresi → Gönderim detayı', async () => {
      await expect(page.locator('#wz-h5')).toBeVisible();
      await expect(page.locator('.wz-rcards')).toContainText('E2E Tam Akış Gönderimi');

      // Anonim gönderimde onay kutusu zorunludur
      const ack = page.locator('.wz-ack input[type="checkbox"]');
      if ((await ack.count()) > 0) {
        await ack.check();
      }

      // Taslak olarak kaydetmeyi de test et
      const draftBtn = page.getByRole('button', { name: /Taslak/i });
      if ((await draftBtn.count()) > 0 && (await draftBtn.isEnabled())) {
        await draftBtn.click();
        await page.waitForTimeout(300);
      }

      // Gönderimi başlat
      const startBtn = page.locator('.wz-foot').getByRole('button', { name: /Başlat|Planla/i });
      await expect(startBtn).toBeEnabled({ timeout: 10_000 });
      await startBtn.click();

      // Onay modalı açılır
      const modal = page.getByRole('dialog');
      await expect(modal).toBeVisible();
      await modal.getByRole('button', { name: /Başlat|Planla/i }).click();

      // Gönderim detay sayfasına yönlendirilmeli
      await page.waitForURL(/\/gonderimler\/(?!yeni)[^/]+/, { timeout: 15_000 });
      await assertHealthyScreen(page, 'yeni-gonderim-detay');
    });

    errs.assertClean('gönderim sihirbazı 5 adım');
  });

  test('Gönderimler listesi filtreleme ve gönderim detayındaki tüm kart/sekmeler çalışır', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/gonderimler`);
    await assertHealthyScreen(page, 'gonderimler-liste');

    // Arama / durum filtresi
    const search = page.locator('input[type="search"], input[placeholder*="Ara"]').first();
    if ((await search.count()) > 0) {
      await search.fill('Bağlılık');
      await page.waitForTimeout(300);
      await search.fill('');
      await page.waitForTimeout(200);
    }

    // İlk gönderim detayına gir
    const firstWave = page
      .locator('main a[href^="/gonderimler/"]')
      .filter({ hasNotText: /Yeni|Tekrarlayan|Otomatik/i })
      .first();
    await expect(firstWave).toBeVisible();
    const href = await firstWave.getAttribute('href');
    await firstWave.click();
    // Sayfa kodu yüklenene kadar liste ekranda kalır; sekmeleri yeni sayfa gelince say
    await expect(page.locator(`main a[href="${href}"]`)).toHaveCount(0, { timeout: 15_000 });
    await assertHealthyScreen(page, 'gonderim-detay');

    // Detaydaki sekmeler (Kişiler, Başarısızlar, Hatırlatmalar vb.)
    const tabs = page.locator('main [role="tab"]');
    const count = await tabs.count();
    for (let i = 0; i < count; i++) {
      await tabs.nth(i).click();
      await page.waitForTimeout(200);
    }

    errs.assertClean('gönderim detay ve sekmeler');
  });

  test('Tekrarlayan gönderimler ve Otomatik gönderim kuralları (liste + detay + yeni kural)', async ({
    page,
  }) => {
    const errs = watchErrors(page);

    // Tekrarlayan gönderimler
    await page.goto(`${PANEL_URL}/gonderimler/tekrarlayan`);
    await assertHealthyScreen(page, 'tekrarlayan-liste');
    const firstRec = page.locator('main table tbody button.link-btn, main a[href^="/gonderimler/tekrarlayan/"]').first();
    if ((await firstRec.count()) > 0) {
      await firstRec.click();
      await page.waitForTimeout(300);
    }

    // Otomatik gönderimler
    await page.goto(`${PANEL_URL}/gonderimler/otomatik`);
    await assertHealthyScreen(page, 'otomatik-liste');
    const firstRule = page
      .locator('main a[href^="/gonderimler/otomatik/"]')
      .filter({ hasNotText: /Yeni/i })
      .first();
    if ((await firstRule.count()) > 0) {
      await firstRule.click();
      await assertHealthyScreen(page, 'otomatik-detay');
    }

    // Yeni otomatik kural sihirbazı
    await page.goto(`${PANEL_URL}/gonderimler/otomatik/yeni`);
    await assertHealthyScreen(page, 'otomatik-yeni');

    errs.assertClean('tekrarlayan ve otomatik kurallar');
  });
});

test('E-posta hatasında telefon ve operatör yerine SMTP nedeni gösterilir', async ({ page }) => {
  await setMockSession(page, { role: 'admin' });
  await page.goto(`${PANEL_URL}/gonderimler/wave-srv-12`);
  const card = page.locator('#basarisiz');
  await expect(card.getByRole('columnheader', { name: 'E-posta' })).toBeVisible();
  await expect(card.getByText('SMTP kimlik doğrulaması başarısız oldu')).toHaveCount(2);
  await expect(card.getByRole('link', { name: 'E-posta ayarları' }).first()).toHaveAttribute('href', '/ayarlar/e-posta');
  await expect(card).not.toContainText('Operatör reddetti');
  await expect(card).not.toContainText('••');
});

test('Duraklatılan kuralda kimin, ne zaman duraklattığı yazar ve aynı banttan devam ettirilir', async ({ page }) => {
  await setMockSession(page, { role: 'ik' });
  await page.goto(`${PANEL_URL}/gonderimler/otomatik/rule-1`);
  await assertHealthyScreen(page, 'otomatik-detay');
  await page.getByRole('button', { name: 'Duraklat' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Duraklat' }).click();
  const band = page.locator('.rule-pause');
  await expect(band).toContainText('duraklattı');
  await band.getByRole('button', { name: 'Devam ettir' }).click();
  await expect(band).toHaveCount(0);
});

test('Bilgi panelinde aksiyon durumları ve gönderim kanal kuralları açıklanır', async ({ page }) => {
  await setMockSession(page, { role: 'admin' });
  await page.goto(`${PANEL_URL}/aksiyonlar`);
  await assertHealthyScreen(page, 'aksiyonlar');
  await page.locator('.topbar').getByRole('button', { name: /Sayfa bilgisi|bilgi/i }).first().click();
  const drawer = page.locator('.page-info__cards');
  await expect(drawer).toContainText('Durumlar');
  await expect(drawer).toContainText('Engellendi: iş ilerleyemiyor');
});
