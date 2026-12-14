import { expect, test } from '@playwright/test';
import { PANEL_URL, assertHealthyScreen, setMockSession, watchErrors } from '../../helpers/mock-helpers';

test.describe('07 · Sistem Ayarları (12 Sekme) — Etkileşimli Kayıt ve Doğrulama E2E', () => {
  test.beforeEach(async ({ page }) => {
    await setMockSession(page, { role: 'admin' });
  });

  test('Genel ayarlar: kurum adı, destek iletişimi ve gizlilik eşiği güncellenip kaydedilir', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/ayarlar/genel`);
    await assertHealthyScreen(page, 'ayarlar-genel');

    // Kurum adını değiştir ve karttaki Kaydet butonuna bas
    const nameInput = page.locator('#sg-name');
    await expect(nameInput).toBeVisible();
    await nameInput.fill('Özbağ Holding A.Ş.');
    const saveCompany = nameInput
      .locator('xpath=ancestor::section[1]')
      .getByRole('button', { name: /Kaydet/i });
    await expect(saveCompany).toBeEnabled();
    await saveCompany.click();
    await page.waitForTimeout(300);

    // Gizlilik eşiği alt sınırı (min 5) güncelle
    const thInput = page.locator('#sg-th');
    await expect(thInput).toBeVisible();
    await thInput.fill('7');
    const saveTh = thInput
      .locator('xpath=ancestor::section[1]')
      .getByRole('button', { name: /Kaydet/i });
    await expect(saveTh).toBeEnabled();
    await saveTh.click();
    await page.waitForTimeout(300);

    // Destek iletişim bilgisi güncelle
    const supInput = page.locator('#sg-sup');
    await expect(supInput).toBeVisible();
    await supInput.fill('destek@ozbag.com');
    const saveSup = supInput
      .locator('xpath=ancestor::section[1]')
      .getByRole('button', { name: /Kaydet/i });
    await expect(saveSup).toBeEnabled();
    await saveSup.click();
    await page.waitForTimeout(300);

    errs.assertClean('ayarlar genel kayıt');
  });

  test('Saklama seçenekleri mobilde hizalanır ve süresiz seçim kaydedilir', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${PANEL_URL}/ayarlar/saklama`);
    const unit = page.getByRole('combobox', { name: 'Kişiler süre birimi' });
    await unit.click();
    const options = page.getByRole('option');
    await expect(options).toHaveText(['Ay', 'Yıl', 'Süresiz']);
    await expect(options.first()).toHaveCSS('flex-direction', 'row');
    await options.last().click();
    await expect(unit).toHaveValue('Süresiz');
    const row = page.locator('.setret > li').filter({ has: unit });
    await expect(row.getByRole('spinbutton')).toHaveCount(0);
    const durations = page.locator('section.setcard').filter({ has: unit });
    const save = durations.getByRole('button', { name: 'Kaydet', exact: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(durations.locator('.setcard__dirty')).toHaveCount(0);
    await expect(save).toBeDisabled();
    await unit.click();
    await page.getByRole('option', { name: 'Yıl', exact: true }).click();
    await expect(row.getByRole('spinbutton')).toHaveValue('1');
    await expect(page.getByText(/Süreyi kısaltırsanız/)).toBeVisible();
  });

  test('SMS, WhatsApp (v25.0 + webhook) ve E-posta sekmeleri alanları doğrular', async ({
    page,
  }) => {
    const errs = watchErrors(page);

    // SMS
    await page.goto(`${PANEL_URL}/ayarlar/sms`);
    await assertHealthyScreen(page, 'ayarlar-sms');
    await expect(page.locator('main')).toContainText(/SMS/i);

    // WhatsApp: v25.0 placeholder ve webhook bölümü
    await page.goto(`${PANEL_URL}/ayarlar/whatsapp`);
    await assertHealthyScreen(page, 'ayarlar-whatsapp');
    const verInput = page.locator('#wa-ver');
    if ((await verInput.count()) > 0) {
      await expect(verInput).toHaveAttribute('placeholder', 'v25.0');
    }
    await expect(page.locator('main')).toContainText(/WhatsApp|webhook/i);

    // E-posta
    await page.goto(`${PANEL_URL}/ayarlar/e-posta`);
    await assertHealthyScreen(page, 'ayarlar-eposta');
    await expect(page.locator('main')).toContainText(/SMTP|E-posta/i);

    errs.assertClean('ayarlar sms whatsapp eposta');
  });

  test('Mesaj şablonları, Doldurma, Saklama ve Katalog sekmeleri (Roller/Etiketler/Kategoriler)', async ({
    page,
  }) => {
    const errs = watchErrors(page);

    // Mesaj şablonları: bir şablon çekmecesini aç
    await page.goto(`${PANEL_URL}/ayarlar/mesaj-sablonlari`);
    await assertHealthyScreen(page, 'ayarlar-mesaj-sablonlari');
    const editTpl = page.locator('main button.link-btn, main table tbody button').first();
    if ((await editTpl.count()) > 0) {
      await editTpl.click();
      await page.waitForTimeout(200);
      if ((await page.getByRole('dialog').count()) > 0) {
        await page.keyboard.press('Escape');
      }
    }

    // Doldurma, Saklama, Kişi rolleri, Rapor etiketleri, Kategoriler, Kaynaklar
    for (const slug of [
      'doldurma',
      'saklama',
      'kisi-rolleri',
      'rapor-etiketleri',
      'kategoriler',
      'kisi-kaynagi',
      'olay-kaynagi',
    ]) {
      await page.goto(`${PANEL_URL}/ayarlar/${slug}`);
      await assertHealthyScreen(page, `ayarlar-${slug}`);
    }

    errs.assertClean('ayarlar diğer sekmeler');
  });

  test('Şablon çekmecesi: değişken çipi metne eklenir, SMS önizlemesi örnek değeri gösterir, tanınmayan değişken uyarılır', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/ayarlar/mesaj-sablonlari`);
    await page.getByRole('button', { name: 'Yeni şablon' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Şablon adı').fill('Deneme');
    const text = dlg.locator('#tp-text');
    await text.fill('Merhaba ');
    await dlg.getByRole('button', { name: '{ad}', exact: true }).click();
    await expect(text).toHaveValue('Merhaba {ad}');
    // Önizleme sunucunun örnek değeriyle dolar (gerçek kişi adı değil)
    await expect(dlg.locator('.phone__bubble')).toContainText('Merhaba Ayşe');
    // Tanınmayan değişken uyarısı, kaydı engeller
    await text.fill('Merhaba {link} {xyz}');
    await expect(dlg.getByText('Tanınmayan değişken: {xyz}')).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
    await page.keyboard.press('Escape');
    errs.assertClean('şablon değişkenleri');
  });

  test('Yerleşik metinler: SMS davet düzenlenir, Düzenlendi olur, varsayılana dönülür', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${PANEL_URL}/ayarlar/mesaj-sablonlari`);
    const list = page.getByTestId('builtin-list');
    await expect(list.locator('li')).toHaveCount(4);
    const row = list.locator('li').filter({ hasText: 'SMS davet' });
    await expect(row).toContainText('Varsayılan');
    await row.getByRole('button', { name: 'Düzenle' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.locator('#bm-body').fill('Merhaba {ad}, anket: {link} ÖZEL');
    await dlg.getByRole('button', { name: 'Kaydet' }).click();
    await expect(row).toContainText('Düzenlendi');
    await row.getByRole('button', { name: 'Varsayılana dön' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Varsayılana dön' }).click();
    await expect(row).not.toContainText('Düzenlendi');
    await expect(row).toContainText('Varsayılan');
    errs.assertClean('yerleşik metinler');
  });
});
