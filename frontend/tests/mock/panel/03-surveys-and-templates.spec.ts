import { expect, test } from '@playwright/test';
import { PANEL_URL, assertHealthyScreen, setMockSession, watchErrors } from '../../helpers/mock-helpers';

test.describe('03 · Anketlerim, Editör ve Şablonlar — Derin E2E', () => {
  test.beforeEach(async ({ page }) => {
    await setMockSession(page, { role: 'admin' });
  });

  test('Anketlerim: durum sekmeleri, arama filtresi ve görünüm geçişleri çalışır', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/anketler`);
    await assertHealthyScreen(page, 'anketler-liste');

    // Durum sekmelerini gez (Tümü / Taslak / Yayında / Arşiv)
    const tabs = page.locator('[role="tablist"] [role="tab"]');
    const tabCount = await tabs.count();
    expect(tabCount).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < tabCount; i++) {
      await tabs.nth(i).click();
      await page.waitForTimeout(150);
    }
    await tabs.first().click();

    // Arama kutusu filtreleme
    const search = page.locator('input[type="search"], input[placeholder*="Ara"]').first();
    if ((await search.count()) > 0) {
      await search.fill('Bağlılık');
      await page.waitForTimeout(350);
      await search.fill('');
      await page.waitForTimeout(250);
    }

    errs.assertClean('anketler liste ve filtre');
  });

  test('Yeni anket oluştur (boş kaynak) → Editörde soru ekle → Mantık/Ayarlar sekmeleri → Önizleme', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errs = watchErrors(page);

    await page.goto(`${PANEL_URL}/anketler`);
    await assertHealthyScreen(page, 'anketler-yeni-baslangic');

    await test.step('Yeni anket penceresinden boş anket oluştur', async () => {
      await page.getByRole('button', { name: /Yeni anket/i }).click();
      const modal = page.getByRole('dialog');
      await expect(modal).toBeVisible();

      // Kaynak: Boş anket (ilk kart)
      await modal.locator('.source-card').first().click();

      // Ad boşken doğrulama uyarısı çıkmalı
      await modal.getByRole('button', { name: /Oluştur/i }).click();
      await expect(modal.locator('.ui-field__error, .form-error').first()).toBeVisible();

      // Geçerli başlıkla oluştur -> otomatik editöre yönlenir
      await modal.locator('#ns-title').fill('E2E Derin Test Anketi');
      await modal.getByRole('button', { name: /Oluştur/i }).click();
      await page.waitForURL(/\/anketler\/[^/]+\/duzenle/, { timeout: 15_000 });
      await assertHealthyScreen(page, 'yeni-anket-editor');
    });

    await test.step('Editörde başlık düzenle ve soldaki paletten yeni soru ekle', async () => {
      const titleInput = page.locator('input.ed-title');
      await expect(titleInput).toHaveValue('E2E Derin Test Anketi');

      // Paletten ilk soru tipine tıkla (ör. 1-5 Ölçek / Tek seçim)
      const paletteBtn = page.locator('.ed-pal button, .ed-palette button').first();
      if ((await paletteBtn.count()) > 0) {
        await paletteBtn.click();
        await page.waitForTimeout(250);
      }
    });

    await test.step('Editör sekmeleri (Mantık / Ayarlar / Sorular) ve Önizleme modalı', async () => {
      const tablist = page.locator('.ed-top__tabs [role="tab"]');
      await expect(tablist).toHaveCount(3);
      await tablist.nth(1).click(); // Mantık
      await page.waitForTimeout(200);
      await tablist.nth(2).click(); // Ayarlar
      await page.waitForTimeout(200);
      await tablist.nth(0).click(); // Düzenle

      // Önizleme butonuna bas -> önizleme penceresi açılıp kapanır
      const previewBtn = page.getByRole('button', { name: /Önizle/i }).first();
      if ((await previewBtn.count()) > 0) {
        await previewBtn.click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
      }
    });

    errs.assertClean('yeni anket oluşturma ve editör');
  });

  test('Mevcut anket detayı: sekmeler arasında gezinme ve düzenleme ekranına geçiş', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/anketler`);
    await assertHealthyScreen(page, 'anketler-detay-baslangic');

    const firstSurvey = page
      .locator('main a[href^="/anketler/"]')
      .filter({ hasNotText: /Yeni/i })
      .first();
    await expect(firstSurvey).toBeVisible();
    const href = await firstSurvey.getAttribute('href');
    await firstSurvey.click();
    // Sayfa kodu yüklenene kadar liste ekranda kalır; sekmeleri yeni sayfa gelince say
    await expect(page.locator(`main a[href="${href}"]`)).toHaveCount(0, { timeout: 15_000 });
    await assertHealthyScreen(page, 'anket-detay');

    // Sayfanın ana sekmelerini gez (taslakta editör bölümleri). Yalnız ilk sekme grubu sayılır:
    // editörün "Düzenle" bölümünde iç sekmeler de var, bölüm değişince onlar kaybolur.
    const detailTabs = page.locator('main [role="tablist"]').first().locator('[role="tab"]');
    await expect(detailTabs.first()).toBeVisible();
    const count = await detailTabs.count();
    for (let i = 0; i < count; i++) {
      await detailTabs.nth(i).click();
      await page.waitForTimeout(200);
    }

    errs.assertClean('anket detay sekmeleri');
  });

  test('Rapor erişimi: yeni ankette seçim, detayda Özel erişime geçip kişi ekleme ve çıkarma', async ({ page }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/anketler`);

    await test.step('Yeni anket penceresinde Standart varsayılan, Özel seçilince açıklama çıkar', async () => {
      await page.getByRole('button', { name: /Yeni anket/i }).click();
      const modal = page.getByRole('dialog');
      await modal.locator('.source-card').first().click();
      await expect(modal.getByRole('radio', { name: /Standart erişim/ })).toBeChecked();
      await modal.getByRole('radio', { name: /Özel erişim/ }).check();
      await expect(modal.getByText(/seçeceğiniz pencere açılır/)).toBeVisible();
      // Oluşturunca kişi seçimi çekmecesi açılır; kapanınca editöre geçilir
      await modal.getByLabel('Anket adı').fill('Özel erişim denemesi');
      await modal.getByRole('button', { name: 'Oluştur' }).click();
      const secim = page.getByRole('dialog', { name: 'Raporu kimler görebilir' });
      await expect(secim.getByRole('radio', { name: /Özel erişim/ })).toBeChecked();
      await expect(secim.locator('.ra-cands input[type="checkbox"]').first()).toBeVisible();
      await secim.getByRole('button', { name: 'Vazgeç' }).click();
      await expect(page).toHaveURL(/\/duzenle$/);
      await page.goto(`${PANEL_URL}/anketler`);
    });

    await test.step('Detay → Rapor erişimi kartı → Özel + kişi seç → kaydet', async () => {
      // Taslağın bağlantısı editöre gider; detay sayfası olan ilk anketi seç
      await expect(page.locator('main a[href^="/anketler/"]:not([href$="/duzenle"])').first()).toBeAttached();
      const hrefs = await page.locator('main a[href^="/anketler/"]').evaluateAll((l) => l.map((a) => a.getAttribute('href') ?? ''));
      const detay = hrefs.find((h) => /^\/anketler\/[^/]+$/.test(h));
      expect(detay).toBeTruthy();
      await page.goto(`${PANEL_URL}${detay}`);
      const kart = page.locator('section', { has: page.getByRole('heading', { name: 'Rapor erişimi' }) });
      await expect(kart.getByText('Standart erişim')).toBeVisible();
      // Yayındaki ankette yönetim rapor sayfasında: düğme oraya götürür ve çekmece açık gelir
      await kart.getByRole('button', { name: /yönet/ }).click();
      const cekmece = page.getByRole('dialog', { name: 'Raporu kimler görebilir' });
      await cekmece.getByRole('radio', { name: /Özel erişim/ }).check();
      await expect(cekmece.getByText(/Henüz kimse seçilmedi/)).toBeVisible();
      const ilk = cekmece.locator('.ra-cands input[type="checkbox"]').first();
      await expect(ilk).toBeVisible();
      await ilk.check();
      await expect(cekmece.getByText('Seçilenler (1)')).toBeVisible();
      // Seçilenler listesinden tek tıkla çıkar, sonra yeniden seç
      await cekmece.locator('.selist__remove').first().click();
      await expect(cekmece.getByText('Seçilenler (0)')).toBeVisible();
      await ilk.check();
      await cekmece.getByRole('button', { name: 'Kaydet' }).click();
      await expect(cekmece).toBeHidden();
      if (/\/raporlar\//.test(page.url())) {
        await expect(page.getByRole('button', { name: 'Erişimi yönet' })).toBeVisible();
        await page.goBack(); // sayfa yeniden yüklenmez, sahte katmandaki kayıt korunur
      }
      await expect(kart.getByText('Özel erişim')).toBeVisible();
      await expect(kart.getByText('Siz ve 1 kişi')).toBeVisible();
    });

    errs.assertClean('rapor erişimi');
  });

  test('Şablonlar: kategori & arama filtreleme, şablon önizleme çekmecesi ve şablondan anket oluşturma', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/sablonlar`);
    await assertHealthyScreen(page, 'sablonlar');

    // Arama kutusunu dene
    const search = page.locator('input[type="search"], input[placeholder*="Ara"]').first();
    if ((await search.count()) > 0) {
      await search.fill('olmayan-xyz-sablon');
      await page.waitForTimeout(200);
      await search.fill('');
      await page.waitForTimeout(200);
    }

    // Bir şablon kartında "Önizle" veya kart başlığına tıklayıp çekmeceyi aç
    const previewBtn = page.getByRole('button', { name: /Önizle|İncele/i }).first();
    if ((await previewBtn.count()) > 0) {
      await previewBtn.click();
      const drawer = page.getByRole('dialog');
      await expect(drawer).toBeVisible();
      // Çekmeceden "Kullan" ile yeni anket oluşturma modalına geç
      const useBtn = drawer.getByRole('button', { name: /Kullan/i }).first();
      if ((await useBtn.count()) > 0) {
        await useBtn.click();
        const modal = page.getByRole('dialog');
        await expect(modal).toBeVisible();
        const createBtn = modal.getByRole('button', { name: /Oluştur/i });
        if ((await createBtn.count()) > 0) {
          await createBtn.click();
          await page.waitForURL(/\/anketler\/[^/]+\/duzenle/, { timeout: 15_000 });
          await assertHealthyScreen(page, 'sablondan-editor');
        }
      }
    }

    errs.assertClean('şablonlar ve şablondan anket oluşturma');
  });
});
