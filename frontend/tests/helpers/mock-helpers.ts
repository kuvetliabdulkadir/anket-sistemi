import { expect, type Page } from '@playwright/test';

const PANEL_PORT = Number(process.env.E2E_PANEL_PORT ?? 5183);
const FILL_PORT = Number(process.env.E2E_FILL_PORT ?? 5184);

export const PANEL_URL = `http://localhost:${PANEL_PORT}`;
export const FILL_URL = `http://localhost:${FILL_PORT}`;

export interface ErrorCollector {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: string[];
  assertClean: (context: string) => void;
}

/** Girişsiz marka/logo uçlarını mocklar (ağ hatası oluşmasın). */
export async function mockBranding(page: Page) {
  await page.route('**/api/branding', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ companyName: 'Özbağ' }),
    });
  });
  await page.route('**/api/branding/logo', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"></svg>',
    });
  });
}

/** Sayfadaki beklenmeyen JS hatalarını, console.error ve 5xx yanıtlarını yakalar. */
export function watchErrors(
  page: Page,
  opts:
    | boolean
    | { ignoreServerErrors?: boolean; ignore401?: boolean; ignore422?: boolean } = false,
): ErrorCollector {
  const ignoreServerErrors = typeof opts === 'boolean' ? opts : Boolean(opts.ignoreServerErrors);
  const ignore401 = typeof opts === 'boolean' ? false : Boolean(opts.ignore401);
  const ignore422 = typeof opts === 'boolean' ? false : Boolean(opts.ignore422);
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const serverErrors: string[] = [];

  void mockBranding(page);

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (ignoreServerErrors && /status of 500|Failed to load resource/i.test(text)) return;
    if (ignore401 && /status of 401/i.test(text)) return;
    if (ignore422 && /status of 422/i.test(text)) return;
    consoleErrors.push(text);
  });
  // Logo yüklenmemişken /api/branding/logo bilerek 404 döner (varsayılan amblem gösterilir).
  // MSW (service worker) cevabı page.route'u atladığı için tarayıcı bunu console.error yazar;
  // bu beklenen 404'ler hata sayılmaz. Konsol mesajında adres olmadığından sayıyla düşülür.
  let logo404 = 0;
  page.on('response', (res) => {
    if (res.status() === 404 && /\/api\/branding\/logo(\?|$)/.test(res.url())) logo404++;
    if (!ignoreServerErrors && res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return {
    pageErrors,
    consoleErrors,
    serverErrors,
    assertClean(context: string) {
      expect(pageErrors, `${context}: beklenmeyen sayfa hatası (pageerror)`).toEqual([]);
      let dusulecek = logo404;
      const kalan = consoleErrors.filter((t) => {
        if (dusulecek > 0 && /status of 404/i.test(t)) {
          dusulecek--;
          return false;
        }
        return true;
      });
      expect(kalan, `${context}: beklenmeyen console.error`).toEqual([]);
      expect(serverErrors, `${context}: beklenmeyen 5xx API hatası`).toEqual([]);
    },
  };
}

/** MSW sahte API içindeki oturum rolünü/durumunu sessionStorage üzerinden kalıcı ayarlar. */
export async function setMockSession(
  page: Page,
  opts: {
    role?: 'admin' | 'ik' | 'birim' | 'calisan';
    unauthenticated?: boolean;
    needsTotp?: boolean;
    mustChangePassword?: boolean;
  } = { role: 'admin' },
) {
  const serialized = JSON.stringify(opts);
  await page.addInitScript((val) => {
    sessionStorage.setItem('anket_e2e_mock', val);
  }, serialized);
  if (page.url().startsWith(PANEL_URL)) {
    await page.evaluate((val) => {
      sessionStorage.setItem('anket_e2e_mock', val);
    }, serialized);
  }
}

/** Sayfa içeriğinin boş olmadığını ve ham çeviri anahtarı sızdırmadığını doğrular. */
export async function assertHealthyScreen(page: Page, pathLabel: string) {
  await expect(page.locator('.boot-screen')).toHaveCount(0, { timeout: 15_000 });
  // Sayfa kodu ihtiyaç anında yüklenir (React.lazy); yükleme göstergesi kalkana kadar bekle
  await expect(page.locator('.page-loading')).toHaveCount(0, { timeout: 15_000 });
  const main = page.locator('main, #root').first();
  await expect(main, `${pathLabel}: ana içerik görünmüyor`).toBeVisible();
  await page.waitForTimeout(250);
  const text = (await page.locator('body').innerText()).trim();
  expect(text.length, `${pathLabel}: sayfa metni boş`).toBeGreaterThan(20);
  expect(text, `${pathLabel}: ham i18n anahtarı görünüyor`).not.toMatch(
    /\b(?:panel|admin|fill|common|surveys|reports|actions):[a-zA-Z0-9_.-]+/,
  );
  await expect(page.locator('.app-fallback')).toHaveCount(0);
}
