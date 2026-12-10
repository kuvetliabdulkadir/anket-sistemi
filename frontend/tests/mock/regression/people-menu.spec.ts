import { expect, test } from '@playwright/test';
import { PANEL_URL, setMockSession } from '../../helpers/mock-helpers';

test('Kişiler doğrudan açıldığında satır menüsü dikey ve tablodan bağımsız açılır', async ({ page }) => {
  await setMockSession(page, { role: 'admin' });
  await page.goto(`${PANEL_URL}/kisiler`);
  await page.locator('tbody .menu > button:visible').first().click();
  const menu = page.locator('.menu__pop:visible').first();
  await expect(menu).toHaveCSS('position', 'fixed', { timeout: 3000 });
  const items = menu.getByRole('menuitem');
  await expect(items.nth(1)).toBeVisible();
  const [first, second] = await items.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()));
  expect(second.top).toBeGreaterThanOrEqual(first.bottom);
});
