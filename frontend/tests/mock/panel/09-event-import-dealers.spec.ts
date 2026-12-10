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

  await page
    .locator('input[type=file][accept*=".xlsx"]')
    .setInputFiles({
      name: "olaylar.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(CSV, "utf8"),
    });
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
