// Olay yükleme: bulunamayan bayi önce sorulur (benzer öneri, yeni aç, atla), sonuçta atlananlar indirilebilir.
import { expect, test } from "@playwright/test";
import {
  PANEL_URL,
  setMockSession,
  watchErrors,
} from "../../helpers/mock-helpers";

const CSV = [
  "telefon,ad,bayi,tarih,işlem",
  "05551112233,Ali,Kadikoy Bayii,10.12.2026,Satış tamamlandı",
  "05551112234,Veli,Yeni Ege Bayi,10.12.2026,Satış tamamlandı",
  "12345,Hatalı,,10.12.2026,Satış tamamlandı",
].join("\n");

test("09 · bulunamayan bayi: öneriyle bağlanır, yeni bayi üst birim seçilince açılır, atlananlar indirilir", async ({
  page,
}) => {
  const errs = watchErrors(page);
  await setMockSession(page, { role: "admin" });
  await page.goto(`${PANEL_URL}/ayarlar/olay-kaynagi`);

  await expect(page.getByRole("heading", { name: "İşlemler ve anketler" })).toBeVisible();
  await expect(page.getByText("Bağlantı durumu")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Dosya seç" })).toBeVisible();
  await expect(page.locator("main details")).toHaveCount(0);
  await page
    .locator('input[type=file][accept*=".xlsx"]')
    .setInputFiles({
      name: "olaylar.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(CSV, "utf8"),
    });
  await expect(page.getByText("Sütun eşleme", { exact: false }).first()).toBeVisible();
  await expect(page.locator("#ev-default-type")).toHaveCount(0);
  await page.getByRole("button", { name: "3 satırı yükle" }).click();

  // Onay ekranı: iki bayi listelenir, Kadıköy için öneri seçili gelir
  await expect(page.getByText("Şu bayiler sistemde bulunamadı")).toBeVisible();
  const satirlar = page
    .locator("table", { hasText: "Dosyadaki bayi" })
    .locator("tbody tr");
  await expect(satirlar).toHaveCount(2);
  await expect(satirlar.first().getByRole("combobox")).toHaveAttribute("autocomplete", "off");
  await expect(satirlar.nth(0).getByRole("combobox")).toHaveValue(
    "Kadıköy Bayi bayisine bağla (öneri)",
  );
  await expect(satirlar.nth(1).getByRole("combobox")).toHaveValue(
    "Yeni bayi olarak aç",
  );

  // Yeni bayi var: üst birim seçilmeden onay kapalı
  const onay = page.getByRole("button", { name: "Onayla ve yükle" });
  await expect(onay).toBeDisabled();
  await page.locator("#ev-dl-parent").click();
  await page.getByRole("option", { name: /Ege Bölgesi/ }).click();
  await expect(onay).toBeEnabled();
  await onay.click();

  // Sonuç: 2 olay, 1 yeni bayi, telefon hatalı satır indirilebilir
  await expect(
    page.getByText("2 olay işlendi, 1 satır atlandı."),
  ).toBeVisible();
  await expect(page.getByText("1 yeni bayi açıldı.")).toBeVisible();
  // Önce tarayıcıda gösterilir, pencerenin içindeki "İndir" ile iner
  await page.getByRole("button", { name: "Atlanan satırları indir" }).click();
  const pencere = page.getByRole("dialog", { name: "atlanan-satirlar.xlsx" });
  await expect(pencere.locator("table td").first()).toBeVisible();
  const indir = page.waitForEvent("download");
  await pencere.getByRole("button", { name: "İndir" }).click();
  expect((await indir).suggestedFilename()).toBe("atlanan-satirlar.xlsx");
  await pencere.getByRole("button", { name: "Kapat" }).click();
  await expect(pencere).toHaveCount(0);
  errs.assertClean("olay yükleme bayi akışı");
});

test("İşlem tutarı tür olarak seçilmez, eksik tür kullanıcıya sorulur", async ({ page }) => {
  await setMockSession(page, { role: "admin" });
  await page.goto(`${PANEL_URL}/ayarlar/olay-kaynagi`);
  await page.goto(`${PANEL_URL}/ayarlar/entegrasyonlar`);
  const duplicate = page.locator("li").filter({ hasText: "Aynı kişiye ait işlem" });
  await expect(duplicate).toContainText("7");
  await page.getByRole("button", { name: "Son 7 gün" }).click();
  await expect(duplicate).toContainText("39");
  await expect(page.getByRole("heading", { name: /Son istekler/ })).toBeVisible();
  await expect(page.locator("main details")).toHaveCount(0);
  await expect(page.getByText("Satır 3 · Telefon geçersiz")).toBeVisible();
  await expect(page.getByRole("button", { name: "Son 7 gün" })).toHaveAttribute("aria-pressed", "true");
  await page.goto(`${PANEL_URL}/ayarlar/olay-kaynagi`);
  await expect(page.getByRole("button", { name: "Dosya seç" })).toBeVisible();
  await expect(page.locator("main details")).toHaveCount(0);
  await page.locator('input[type=file][accept*=".xlsx"]').setInputFiles({
    name: "eksik.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Müşteri Telefonu,İşlem Tarihi,İşlem Tutarı\n05551112233,10.12.2026,50"),
  });
  await expect(page.locator("#ev-default-type")).toBeVisible();
  await expect(page.getByRole("button", { name: /satırı yükle/ })).toBeDisabled();
});

test("Yeni işlemden anket bağlanır, eski işlem ayrı görünür", async ({ page }) => {
  await setMockSession(page, { role: "admin" });
  await page.goto(`${PANEL_URL}/ayarlar/olay-kaynagi`);
  await page.getByRole("button", { name: /Eski işlemler/ }).click();
  await expect(page.getByRole("button", { name: "Satış tamamlandı" })).toBeVisible();
  await page.getByRole("button", { name: /Güncel/ }).click();
  await expect(page.getByRole("button", { name: "Dosya seç" })).toBeVisible();
  await expect(page.locator("main details")).toHaveCount(0);
  await page.locator('input[type=file][accept*=".xlsx"]').setInputFiles({
    name: "yeni.csv", mimeType: "text/csv",
    buffer: Buffer.from("Telefon,Tarih,İşlem,Ürün,Tutar\n05551112233,10.12.2026,Fındık alımı,Tombul,100"),
  });
  await page.getByRole("button", { name: /satırı yükle/ }).click();
  await page.getByRole("button", { name: "Anket bağla" }).click();
  await expect(page.getByText("Ek alanlar · Ürün, Tutar")).toBeVisible();
  await page.getByRole("button", { name: "Eski işlemlere taşı" }).click();
  await expect(page.getByRole("row", { name: /Fındık alımı/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Eski işlemler/ }).click();
  await page.getByRole("button", { name: "Fındık alımı" }).click();
  await page.getByRole("button", { name: "Güncel listeye al" }).click();
  await page.getByRole("button", { name: /Güncel \(/ }).click();
  await page.getByRole("button", { name: "Anket bağla" }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  const search = page.getByRole("textbox", { name: "Anket ara" });
  await expect(search).toHaveAttribute("autocomplete", "off");
  await search.fill("yok-123");
  await expect(page.getByText("Aramanızla eşleşen anket yok.")).toBeVisible();
  await search.fill("Memnuniyeti");
  const survey = page.getByRole("radio", { name: /İşlem Memnuniyeti/ });
  await survey.check();
  await expect(survey).toBeChecked();
  await expect(survey).toHaveCSS("appearance", "none");
  const channels = page.locator(".ev-channels");
  await expect(page.locator(".ev-route")).toHaveText("Yalnızca SMS");
  await channels.getByRole("checkbox", { name: /SMS/ }).uncheck();
  await expect(page.getByRole("button", { name: "Bağla ve etkinleştir" })).toBeDisabled();
  await channels.getByRole("checkbox", { name: /E-posta/ }).check();
  await expect(page.locator(".ev-route")).toHaveText("Yalnızca E-posta");
  await channels.getByRole("checkbox", { name: /SMS/ }).check();
  await expect(page.locator(".ev-route")).toContainText("E-posta → SMS");
  await channels.getByRole("button", { name: "SMS kanalını öne al" }).click();
  await expect(page.locator(".ev-route")).toContainText("SMS → E-posta");
  if (process.env.CAPTURE_SETTINGS) await page.locator(".ev-inspect").screenshot({ path: "../docs/anket-secimi.png" });
  await expect(page.locator("main select")).toHaveCount(0);
  await page.getByRole("button", { name: "Bağla ve etkinleştir" }).click();
  await expect(page.getByRole("link", { name: "İşlem Memnuniyeti" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Fındık alımı/ })).toContainText("Aktif");
  const rule = page.locator(".ev-rule").first();
  await rule.locator("a").click();
  const pause = page.getByRole("button", { name: "Duraklat", exact: true });
  await pause.click();
  await expect(pause).toHaveCount(2);
  await pause.last().click();
  // Başlıkta ve duraklatma bandında devam ettir düğmesi; bantta kimin duraklattığı yazar
  await expect(page.getByRole("button", { name: "Devam ettir" })).toHaveCount(2);
  await expect(page.locator(".rule-pause")).toContainText("duraklattı");
  await page.getByRole("button", { name: "Örnek satış olayı gönder" }).click();
  await expect(page.locator(".rw-log")).toContainText("Örnek Müşteri");
  await page.goBack();
  await expect(rule).toContainText("Duraklatıldı");
  await expect(rule.locator(".ev-rule__pause")).toContainText("duraklattı");
  await expect(rule.getByRole("button", { name: "Devam ettir" })).toBeVisible();
  await page.getByRole("button", { name: "Fındık alımı" }).click();
  const history = page.locator(".ev-history");
  await expect(history.locator(".ev-route")).toContainText("SMS → E-posta");
  await expect(history.locator(".rw-log")).toContainText("Örnek Müşteri");
  await expect(history.locator(".rw-log")).toContainText("Kural duraklatılmış");
  if (process.env.CAPTURE_SETTINGS) await expect(page.getByText(/Örnek satış olayı düştü/)).toBeHidden({ timeout: 10000 });
  await expect(history.locator(".rw-log thead th")).toHaveCount(4);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(rule).toBeVisible();
    if (process.env.CAPTURE_SETTINGS) await history.screenshot({ path: "../docs/gecmis-" + width + ".png" });
    expect(await history.locator(".rw-log").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const title = await rule.locator("a").boundingBox();
    const info = await rule.locator(".ev-rule__info").boundingBox();
    expect(info!.y - title!.y - title!.height).toBeGreaterThanOrEqual(3);
    expect(await page.locator(".ev-grid").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
});

test("Entegrasyonlarda uzun yetkiler adı sıkıştırmaz, açıklamalar durumun altında kalır", async ({ page }) => {
  await setMockSession(page, { role: "admin" });
  await page.clock.setFixedTime(new Date("2026-12-17T10:00:00Z"));
  await page.goto(`${PANEL_URL}/ayarlar/entegrasyonlar`);
  await page.emulateMedia({ colorScheme: "dark" });
  const date = page.locator("#apk-exp");
  for (const invalid of ["16122026", "18122036", "31022028", "01019999", "01010001"]) {
    await date.fill(invalid);
    await expect(date).toHaveAttribute("aria-invalid", "true");
  }
  await date.fill("17122026");
  const open = page.locator(".dinput__box").filter({ has: date }).getByRole("button", { name: "Takvimi aç" });
  await open.click();
  const calendar = page.getByRole("dialog", { name: "Tarih seçimi" });
  await expect(calendar).toContainText("Aralık 2026");
  await expect(calendar.getByRole("button", { name: "Önceki ay" })).toBeDisabled();
  await expect(calendar.getByRole("button", { name: "16.12.2026" })).toBeDisabled();
  if (process.env.CAPTURE_SETTINGS) await calendar.screenshot({ path: "../docs/takvim.png" });
  await calendar.getByRole("button", { name: "Sonraki ay" }).click();
  await calendar.getByRole("button", { name: "02.01.2027" }).click();
  await expect(date).toHaveValue("02.01.2027");
  await open.click();
  await calendar.getByRole("button", { name: "Temizle" }).click();
  await expect(date).toHaveValue("");
  await page.locator("#apk-name").fill("Canlı Deneme");
  await page.setViewportSize({ width: 390, height: 750 });
  await date.fill("17122036");
  await open.click();
  await expect(calendar.getByRole("button", { name: "Sonraki ay" })).toBeDisabled();
  await expect(calendar.getByRole("button", { name: "18.12.2036" })).toBeDisabled();
  await expect.poll(async () => calendar.evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
  })).toBe(true);
  await calendar.getByRole("button", { name: "Bugün" }).click();
  await expect(date).toHaveValue("17.12.2026");
  await date.fill("01019999");
  await expect(page.getByRole("button", { name: "Anahtar oluştur", exact: true })).toBeDisabled();
  await date.clear();
  await date.blur();
  const first = page.locator(".api-scopes input").first();
  await expect(first).toHaveCSS("appearance", "none");
  await first.focus();
  await first.press("Space");
  await expect(first).not.toBeChecked();
  for (const checkbox of await page.locator(".api-scopes input").all()) await checkbox.check();
  await page.getByRole("button", { name: "Anahtar oluştur", exact: true }).click();
  const row = page.locator(".api-keys li").filter({ hasText: "Canlı Deneme" }).first();
  await expect(row).toBeVisible();
  await page.locator(".setcard").filter({ has: row }).getByRole("button", { name: "Kapat", exact: true }).click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(page.locator(".api-scope-list .ev-option")).toHaveCount(4);
    const positions = await page.locator(".api-scope-list .ev-option").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top));
    expect(new Set(positions).size).toBe(width === 390 ? 4 : 2);
    if (process.env.CAPTURE_SETTINGS) await page.locator(".setcard").filter({ has: row }).screenshot({ path: "../docs/anahtar-" + width + ".png", mask: [page.locator(".apikey")] });
    const box = await row.locator("strong").boundingBox();
    expect(box!.height).toBeLessThan(28);
    expect((await row.locator(".apikey-details").boundingBox())!.y).toBeGreaterThan(box!.y + box!.height);
    const result = page.locator(".ev-result").filter({ hasText: "İmza tutmadı" });
    const badge = await result.locator(":scope > :first-child").boundingBox();
    expect((await result.locator(".table__sub").boundingBox())!.y).toBeGreaterThan(badge!.y + badge!.height);
    for (const section of [row, page.locator(".ev-requests")]) {
      expect(await section.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
  }
});

test("Hatalı istek kartından yetkisiz ve reddedilen istekler listelenir; kısmen kabulün açıklaması görünür", async ({ page }) => {
  await setMockSession(page, { role: "admin" });
  await page.goto(`${PANEL_URL}/ayarlar/entegrasyonlar`);
  const stats = page.locator(".setstat");
  await expect(page.getByText("Kısmen kabul").first()).toBeVisible();
  await expect(page.locator('span[title="3 satır kabul edildi, 1 satır atlandı"]')).toBeVisible();
  await stats.locator("div").filter({ hasText: "Hatalı istek" }).getByRole("button", { name: "Listele" }).click();
  await expect(page.getByRole("heading", { name: /Hatalı istekler/ })).toBeVisible();
  await expect(page.getByText("Yetkisiz anahtar")).toBeVisible();
  await expect(page.getByText("Anahtar iptal edilmiş")).toBeVisible();
  await expect(page.locator(".ev-requests").getByText("Kısmen kabul")).toHaveCount(0);
  await page.getByRole("button", { name: "Son isteklere dön" }).first().click();
  await expect(page.getByRole("heading", { name: /Son istekler/ })).toBeVisible();
});
