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
  const indir = page.waitForEvent("download");
  await page.getByRole("button", { name: "Atlanan satırları indir" }).click();
  expect((await indir).suggestedFilename()).toBe("atlanan-satirlar.xlsx");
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
  const survey = page.getByRole("combobox", { name: "Anket", exact: true });
  await survey.fill("Memnuniyeti");
  await page.getByRole("option", { name: "İşlem Memnuniyeti" }).click();
  await expect(survey).toHaveValue("İşlem Memnuniyeti");
  await expect(page.locator("main select")).toHaveCount(0);
  await page.getByRole("button", { name: "Bağla ve etkinleştir" }).click();
  await expect(page.getByRole("link", { name: "İşlem Memnuniyeti" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Fındık alımı/ })).toContainText("Aktif");
  const rule = page.locator(".ev-rule").first();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(rule).toBeVisible();
    const title = await rule.locator("a").boundingBox();
    const info = await rule.locator(".ev-rule__info").boundingBox();
    expect(info!.y - title!.y - title!.height).toBeGreaterThanOrEqual(3);
    expect(await page.locator(".ev-grid").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
});

test("Entegrasyonlarda uzun yetkiler adı sıkıştırmaz, açıklamalar durumun altında kalır", async ({ page }) => {
  await setMockSession(page, { role: "admin" });
  await page.goto(`${PANEL_URL}/ayarlar/entegrasyonlar`);
  await page.locator("#apk-name").fill("Canlı Deneme");
  const first = page.locator(".api-scopes input").first();
  await expect(first).toHaveCSS("appearance", "none");
  await first.focus();
  await first.press("Space");
  await expect(first).not.toBeChecked();
  for (const checkbox of await page.locator(".api-scopes input").all()) await checkbox.check();
  await page.getByRole("button", { name: "Anahtar oluştur", exact: true }).click();
  const row = page.locator(".api-keys li").filter({ hasText: "Canlı Deneme" }).first();
  await expect(row).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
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
