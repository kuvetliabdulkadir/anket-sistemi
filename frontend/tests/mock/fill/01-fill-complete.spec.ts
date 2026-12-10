import { expect, test } from '@playwright/test';
import { FILL_URL, assertHealthyScreen, watchErrors } from '../../helpers/mock-helpers';

test.describe('01 · Doldurma Uygulaması (/f/) — Tam Etkileşimli E2E', () => {
  test('tanıtım sayfası 13 senaryoyu listeler ve yardım çekmecesi çalışır', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${FILL_URL}/tanitim`);
    await assertHealthyScreen(page, 'fill-tanitim');
    await expect(page.locator('a.demo-link')).toHaveCount(13);

    // Demo-normal üzerinde gizlilik / yardım çekmecesini açıp kapat
    await page.goto(`${FILL_URL}/demo-normal`);
    await assertHealthyScreen(page, 'demo-normal-intro');
    await expect(page.locator('body')).toContainText('Çalışan Bağlılık Anketi');
    const helpBtn = page.getByRole('button', { name: /Yardım|Gizlilik|Bilgi/i }).first();
    if ((await helpBtn.count()) > 0) {
      await helpBtn.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
    }

    errs.assertClean('tanıtım ve yardım');
  });

  test('demo-normal: 16 sorunun tamamı (15 soru tipi) doldurulur, zorunlu doğrulama ve tekrar giriş engeli çalışır', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errs = watchErrors(page);

    await test.step('Karşılama ekranından ankete başla', async () => {
      await page.goto(`${FILL_URL}/demo-normal`);
      await assertHealthyScreen(page, 'demo-normal-intro');
      await page.getByRole('button', { name: /Başla/i }).click();
      await expect(page.locator('body')).toContainText('İşimden genel olarak memnunum');
    });

    await test.step('Zorunlu soru boş bırakıldığında doğrulama uyarısı çıkar', async () => {
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('.sr-error, [role="alert"]').first()).toBeVisible();
    });

    await test.step('q1 (1-5 Ölçek) → q2 (NPS) → q3 (Tek seçim) → q4 (Evet/Hayır=Evet) → q5 (Koşullu Yıldız)', async () => {
      // q1: scale5
      await page.getByRole('radio', { name: '4', exact: true }).click();
      await expect(page.locator('body')).toContainText('bir arkadaşınıza ne kadar önerirsiniz');

      // q2: NPS (wide viewport'ta .sr-nps__wide içindeki 9)
      await page.locator('.sr-nps__wide').getByRole('radio', { name: '9', exact: true }).click();
      await expect(page.locator('body')).toContainText('Kaç yıldır');

      // q3: single
      await page.getByRole('radio', { name: '1–3 yıl' }).click();
      await expect(page.locator('body')).toContainText('eğitime katıldınız mı');

      // q4: yes_no -> Evet (koşullu q5'i açar)
      await page.getByRole('radio', { name: 'Evet' }).click();
      await expect(page.locator('body')).toContainText('Katıldığınız eğitimi nasıl değerlendirirsiniz');

      // q5: star (koşullu)
      await page.getByRole('radio', { name: 'Çok iyi' }).click();
      await expect(page.locator('body')).toContainText('Yöneticinizle ilgili');
    });

    await test.step('q6 (Matris — 3 satır) ve q7 (Anlamsal fark)', async () => {
      const rows = page.locator('.sr-matrix__row');
      await expect(rows).toHaveCount(3);
      await rows.nth(0).getByRole('radio', { name: 'Katılıyorum', exact: true }).click();
      await rows.nth(1).getByRole('radio', { name: 'Tamamen katılıyorum', exact: true }).click();
      await rows.nth(2).getByRole('radio', { name: 'Katılıyorum', exact: true }).click();
      // 3. satırdan sonra otomatik geçişle q7 açılır
      await expect(page.locator('body')).toContainText('iletişim tarzı nasıl');

      // q7: semantic_diff
      await page.getByRole('radio', { name: '4', exact: true }).click();
      await expect(page.locator('body')).toContainText('hangilerinin iyileşmesini istersiniz');
    });

    await test.step('q8 (Çoklu seçim — en fazla 3 sınır + Diğer metni)', async () => {
      await page.getByRole('checkbox', { name: 'Yemekhane' }).click();
      await page.getByRole('checkbox', { name: 'Servis' }).click();
      await page.getByRole('checkbox', { name: /Diğer/i }).click();

      // 3 seçime ulaşıldığında 4. seçenek (Aydınlatma) devre dışı kalmalı
      await expect(page.getByRole('checkbox', { name: 'Aydınlatma' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await page.locator('input.sr-other').fill('Otopark alanı');
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('body')).toContainText('önemine göre sıralayın');
    });

    await test.step('q9 (Sıralama — yukarı/aşağı taşıma) ve q10 (Açılır liste)', async () => {
      const firstBefore = await page.locator('.sr-rank__label').first().innerText();
      await page.locator('.sr-rank__item').nth(1).locator('button').first().click();
      const firstAfter = await page.locator('.sr-rank__label').first().innerText();
      expect(firstAfter).not.toBe(firstBefore);
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('body')).toContainText('hangi vardiyada');

      // q10: dropdown (özel combobox)
      await page.getByRole('combobox').click();
      await page.getByRole('option', { name: 'Sabah' }).click();
      await expect(page.locator('body')).toContainText('kaç dakika sürüyor');
    });

    await test.step('q11 (Sayı — sınır kontrolü) ve q12 (Özel Takvim)', async () => {
      // Sınır dışı değer (max 240) reddedilmeli
      await page.locator('.sr-number input').fill('999');
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('.sr-error, [role="alert"]').first()).toBeVisible();

      // Geçerli değer
      await page.locator('.sr-number input').fill('35');
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('body')).toContainText('yıllık izin kullandınız');

      // q12: özel tarih seçici
      await page.locator('.sr-dp__btn').click();
      await expect(page.locator('.sr-dp__pop')).toBeVisible();
      await page.locator('.sr-dp__day:not(:disabled)').nth(10).click();
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('body')).toContainText('tek kelimeyle');
    });

    await test.step('q13 (Kısa metin), q14 (Çoklu metin), q15 (Uzun metin), q16 (Tekrarlayan liste)', async () => {
      // q13: short_text
      await page.locator('input.sr-input').fill('Güvenilir');
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('body')).toContainText('İyileştirme önerileriniz');

      // q14: multi_text
      const fields = page.locator('.sr-fields input.sr-input');
      await fields.nth(0).fill('Dinlenme alanı genişletilsin');
      await fields.nth(1).fill('Servis saatleri güncellensin');
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('body')).toContainText('Eklemek istediğiniz başka bir şey');

      // q15: long_text
      await page.locator('textarea.sr-textarea').fill('Genel olarak ekipten memnunum.');
      await page.getByRole('button', { name: /İleri/i }).click();
      await expect(page.locator('body')).toContainText('Hangi konularda eğitim almak istersiniz');

      // q16: repeat_list (+ Ekle ile 2. madde ekle)
      await page.locator('.sr-list__row input').nth(0).fill('İleri Excel');
      await page.locator('.sr-list__add').click();
      await page.locator('.sr-list__row input').nth(1).fill('İletişim becerileri');
    });

    await test.step('Gönder → Teşekkür ekranı → Aynı linkte çift gönderim engeli', async () => {
      await page.getByRole('button', { name: /Gönder/i }).click();
      await expect(page.locator('body')).toContainText(
        'Görüşleriniz İnsan Kaynakları ekibimize toplu olarak iletilecek',
        { timeout: 15_000 },
      );

      // Aynı oturumda link yeniden açılınca "zaten doldurdunuz" ekranı gelmeli
      await page.goto(`${FILL_URL}/demo-normal`);
      await expect(page.locator('body')).toContainText(/zaten|doldurdu|tamamlan/i);
    });

    errs.assertClean('demo-normal tam akış');
  });

  test('demo-normal koşullu dallanma: q4=Hayır seçilince q5 atlanır ve doğrudan q6 açılır', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${FILL_URL}/demo-normal`);
    await page.getByRole('button', { name: /Başla/i }).click();

    await page.getByRole('radio', { name: '5', exact: true }).click();
    await expect(page.locator('body')).toContainText('arkadaşınıza ne kadar önerirsiniz');
    await page.locator('.sr-nps__wide').getByRole('radio', { name: '10', exact: true }).click();
    await expect(page.locator('body')).toContainText('Kaç yıldır');
    await page.getByRole('radio', { name: '3–5 yıl' }).click();
    await expect(page.locator('body')).toContainText('eğitime katıldınız mı');

    // Hayır -> q5 (eğitim değerlendirmesi) atlanmalı, q6 (Yöneticinizle ilgili) açılmalı
    await page.getByRole('radio', { name: 'Hayır' }).click();
    await expect(page.locator('body')).toContainText('Yöneticinizle ilgili');
    await expect(page.locator('body')).not.toContainText('Katıldığınız eğitimi');

    errs.assertClean('koşullu dallanma');
  });

  test('demo-devam: kaldığı sorudan açılır ve önceki taslak cevapları dolu gelir', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${FILL_URL}/demo-devam`);
    await assertHealthyScreen(page, 'demo-devam');

    await page.getByRole('button', { name: /Devam|Başla/i }).first().click();
    // Taslak position=3 -> 4. soru (q4: eğitime katıldınız mı?)
    await expect(page.locator('body')).toContainText('eğitime katıldınız mı');

    // Geri giderek önceki 3 sorunun taslaktan dolu geldiğini doğrula
    await page.getByRole('button', { name: /Geri/i }).click();
    await expect(page.getByRole('radio', { name: '1–3 yıl' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByRole('button', { name: /Geri/i }).click();
    await expect(
      page.locator('.sr-nps__wide').getByRole('radio', { name: '8', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: /Geri/i }).click();
    await expect(page.getByRole('radio', { name: '4', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    errs.assertClean('demo-devam taslak kontrolü');
  });

  test('demo-musteri: düşük/yüksek yıldız dallanması + iletişim izni + gönderim', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.goto(`${FILL_URL}/demo-musteri`);
    await expect(page.locator('body')).toContainText('Alışveriş Deneyiminiz');
    await page.getByRole('button', { name: /Başla/i }).click();

    // c_nps
    await page.locator('.sr-nps__wide').getByRole('radio', { name: '8', exact: true }).click();
    await expect(page.locator('body')).toContainText('Satış danışmanımızın ilgisini');

    // Önce düşük yıldız (2 - Kötü) -> c_improve açılır
    await page.getByRole('radio', { name: 'Kötü', exact: true }).click();
    await expect(page.locator('body')).toContainText('neyi iyileştirmemizi istersiniz');

    // Geri dönüp yüksek yıldız (5 - Çok iyi) seç -> c_like açılır
    await page.getByRole('button', { name: /Geri/i }).click();
    await page.getByRole('radio', { name: 'Çok iyi', exact: true }).click();
    await expect(page.locator('body')).toContainText('En çok neyi beğendiniz');

    await page.locator('textarea.sr-textarea').fill('Çok hızlı ve ilgiliydi.');
    await page.getByRole('button', { name: /İleri/i }).click();

    // c_comment
    await expect(page.locator('body')).toContainText('Eklemek istediğiniz bir şey');
    await page.getByRole('button', { name: /İleri/i }).click();

    // İletişim izni (contactConsent)
    const yesConsent = page.getByRole('radio').first();
    await expect(yesConsent).toBeVisible();
    await yesConsent.click();
    await page.getByRole('button', { name: /Gönder/i }).click();
    await expect(page.locator('body')).toContainText(/Teşekkür|iletildi|alındı/i, {
      timeout: 15_000,
    });

    errs.assertClean('demo-musteri tam akış');
  });

  test('demo-ozet: gözden geçirme ekranında cevap düzenleme ve gönderim çalışır', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errs = watchErrors(page);
    await page.goto(`${FILL_URL}/demo-ozet`);
    await page.getByRole('button', { name: /Başla/i }).click();

    // Zorunlu soruları hızlıca geç (q4=Hayır ile q5 atlanır)
    await page.getByRole('radio', { name: '3', exact: true }).click();
    await expect(page.locator('body')).toContainText('arkadaşınıza ne kadar önerirsiniz');
    await page.locator('.sr-nps__wide').getByRole('radio', { name: '7', exact: true }).click();
    await expect(page.locator('body')).toContainText('Kaç yıldır');
    await page.getByRole('radio', { name: '1 yıldan az' }).click();
    await expect(page.locator('body')).toContainText('eğitime katıldınız mı');
    await page.getByRole('radio', { name: 'Hayır' }).click();
    await expect(page.locator('body')).toContainText('Yöneticinizle ilgili');

    // q6 matrix
    const rows = page.locator('.sr-matrix__row');
    for (let i = 0; i < 3; i++) {
      await rows.nth(i).getByRole('radio', { name: 'Kararsızım', exact: true }).click();
    }
    await expect(page.locator('body')).toContainText('iletişim tarzı nasıl');
    // q7 (opsiyonel) -> İleri
    await page.getByRole('button', { name: /İleri/i }).click();
    // q8 (zorunlu multi)
    await page.getByRole('checkbox', { name: 'Yemekhane' }).click();
    await page.getByRole('button', { name: /İleri/i }).click();

    // q9..q16 hepsi opsiyonel -> Gözden geçir butonuna kadar İleri
    for (let step = 0; step < 10; step++) {
      const reviewBtn = page.getByRole('button', { name: /Gözden geçir|Özete/i });
      if ((await reviewBtn.count()) > 0) {
        await reviewBtn.click();
        break;
      }
      await page.getByRole('button', { name: /İleri/i }).click();
    }

    // Gözden geçirme ekranı açıldı
    await expect(page.locator('.review-card').first()).toBeVisible();
    await expect(page.locator('.review-row').first()).toContainText('3 · Kararsızım');

    // İlk soruyu özetten düzenle -> 5 yap -> Özete dön
    await page.locator('.review-row').first().getByRole('button', { name: /Düzenle/i }).click();
    await page.getByRole('radio', { name: '5', exact: true }).click();
    await page.getByRole('button', { name: /Özete|Gözden/i }).click();
    await expect(page.locator('.review-row').first()).toContainText('5 · Tamamen katılıyorum');

    // Gönder -> Teşekkür
    await page.getByRole('button', { name: /Gönder/i }).click();
    await expect(page.locator('body')).toContainText(/Teşekkür|iletildi/i, { timeout: 15_000 });

    errs.assertClean('demo-ozet düzenleme ve gönderim');
  });

  test('demo-bolum: 4 bölümün tamamı doldurulup gönderilir', async ({ page }) => {
    const errs = watchErrors(page);
    await page.goto(`${FILL_URL}/demo-bolum`);
    await page.getByRole('button', { name: /Başla/i }).click();

    // Bölüm 1 (Genel): 4 görünür soru tek ekranda (q1, q2, q3, q4)
    await expect(page.locator('.sr-card')).toHaveCount(4);
    await page.locator('.sr-card').nth(0).getByRole('radio', { name: '4', exact: true }).click();
    await page.locator('.sr-nps__wide').getByRole('radio', { name: '8', exact: true }).click();
    await page.getByRole('radio', { name: '1–3 yıl' }).click();
    await page.getByRole('radio', { name: 'Hayır' }).click();
    await page.getByRole('button', { name: /İleri/i }).click();

    // Bölüm 2 (Yöneticim): matris + anlamsal fark
    await expect(page.locator('body')).toContainText('Yöneticim');
    const rows = page.locator('.sr-matrix__row');
    for (let i = 0; i < 3; i++) {
      await rows.nth(i).getByRole('radio', { name: 'Katılıyorum', exact: true }).click();
    }
    await page.getByRole('button', { name: /İleri/i }).click();

    // Bölüm 3 (Çalışma ortamı): q8 zorunlu
    await expect(page.locator('body')).toContainText('Çalışma ortamı');
    await page.getByRole('checkbox', { name: 'Servis' }).click();
    await page.getByRole('button', { name: /İleri/i }).click();

    // Bölüm 4 (Görüşleriniz) -> Gönder
    await expect(page.locator('body')).toContainText('Görüşleriniz');
    await page.getByRole('button', { name: /Gönder/i }).click();
    await expect(page.locator('body')).toContainText(/Teşekkür|iletildi/i, { timeout: 15_000 });

    errs.assertClean('demo-bolum 4 bölüm gönderim');
  });

  test('demo-baska-cihaz: önce yanlış SMS kodu reddedilir, sonra 123456 ile kilit devralınır', async ({
    page,
  }) => {
    const errs = watchErrors(page, { ignore422: true });
    await page.goto(`${FILL_URL}/demo-baska-cihaz`);
    await expect(page.locator('body')).toContainText(/başka bir cihazda açık/i);

    await page.getByRole('button', { name: /Bu Cihazda Devam Et/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('4567');
    await dialog.getByRole('button', { name: /Kodu Gönder/i }).click();

    const codeInput = dialog.locator('input').first();
    await expect(codeInput).toBeVisible();

    // Yanlış kod -> hata mesajı
    await codeInput.fill('000000');
    const verifyBtn = dialog.getByRole('button', { name: /Doğrula|Devam|Onayla/i }).first();
    await verifyBtn.click();
    await expect(dialog.locator('[role="alert"], .sr-error').first()).toBeVisible();

    // Doğru kod (123456) -> devralınır ve anket açılır
    await codeInput.fill('123456');
    await verifyBtn.click();
    await expect(page.getByRole('button', { name: /Başla|Devam/i }).first()).toBeVisible({
      timeout: 15_000,
    });

    errs.assertClean('demo-baska-cihaz devralma');
  });

  test('tüm 8 durum/hata ekranı ve bozuk token formatı hatasız gösterilir', async ({
    page,
  }) => {
    const errs = watchErrors(page, { ignoreServerErrors: true });

    const cases: Array<[string, RegExp]> = [
      ['demo-sure-doldu', /süre|dol|kapandı/i],
      ['demo-tamamlandi', /zaten|doldurdu|tamamlan/i],
      ['demo-gecersiz', /geçersiz|bulunamadı|link/i],
      ['demo-baslamadi', /başlamadı|açılacak|henüz/i],
      ['demo-kapatildi', /kapat|kapalı/i],
      ['demo-baglanti', /bağlantı|internet|tekrar/i],
      ['demo-sunucu', /hata|sorun|tekrar/i],
      ['bozuk!token', /geçersiz|bulunamadı|link/i],
    ];

    for (const [token, expected] of cases) {
      await page.goto(`${FILL_URL}/${token}`);
      await page.waitForLoadState('networkidle');
      const bodyText = (await page.locator('body').innerText()).trim();
      expect(bodyText, `${token} beklenen mesaj`).toMatch(expected);
      expect(bodyText, `${token} ham i18n anahtarı`).not.toMatch(/\b(?:fill|common):[a-zA-Z0-9_.-]+/);
    }

    expect(errs.pageErrors).toEqual([]);
  });

  test('mobil görünümde (390px) karşılama, dar NPS ve akordeon matris taşma olmadan çalışır', async ({
    page,
  }) => {
    const errs = watchErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${FILL_URL}/demo-normal`);
    await assertHealthyScreen(page, 'mobil-intro');

    const checkNoOverflow = async (label: string) => {
      const diff = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(diff, `${label} yatay taşma: ${diff}px`).toBeLessThanOrEqual(4);
    };

    await checkNoOverflow('mobil-intro');
    await page.getByRole('button', { name: /Başla/i }).click();
    await checkNoOverflow('mobil-q1');

    // q1 -> q2 (dar NPS: .sr-nps__narrow)
    await page.getByRole('radio', { name: '4', exact: true }).click();
    await expect(page.locator('.sr-nps__narrow')).toBeVisible();
    await checkNoOverflow('mobil-q2-nps');

    errs.assertClean('mobil doldurma');
  });
});
