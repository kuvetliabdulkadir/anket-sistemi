import { expect, test } from '@playwright/test';
import { PANEL_URL, setMockSession } from '../../helpers/mock-helpers';

for (const path of ['kisiler', 'anketler', 'raporlar']) {
  test(`${path} güncelleme zamanı İstanbul saatini gösterir`, async ({ page }) => {
    await setMockSession(page, { role: 'admin' });
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto(`${PANEL_URL}/${path}`);
    const stamp = page.locator('main tbody time[datetime]').first();
    await expect(stamp).toBeVisible();
    const iso = await stamp.getAttribute('datetime');
    const local = new Date(iso!).toLocaleString('sv-SE', { timeZone: 'Europe/Istanbul' });
    const [year, month, day, hour, minute] = local.split(/[- :]/);
    const months = 'Oca Şub Mar Nis May Haz Tem Ağu Eyl Eki Kas Ara'.split(' ');
    await expect(stamp).toHaveText(`${Number(day)} ${months[Number(month) - 1]} ${year} · ${hour}:${minute}`);
    if (path !== 'kisiler') {
      await page.setViewportSize({ width: 390, height: 850 });
      await expect(page.locator('main time[datetime]').first()).toHaveText(/\d{4} · \d{2}:\d{2}/);
    }
  });
}
