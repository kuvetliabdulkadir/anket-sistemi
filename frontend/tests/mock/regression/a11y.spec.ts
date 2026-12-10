import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { assertHealthyScreen, FILL_URL, PANEL_URL, setMockSession, watchErrors } from '../../helpers/mock-helpers';

async function assertNoCriticalA11y(page: Page, ekran: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const critical = results.violations.filter((v) => v.impact === 'critical');
  expect(
    critical.map((v) => ({
      id: v.id,
      help: v.help,
      nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    })),
    `${ekran}: kritik erişilebilirlik (WCAG) ihlali bulundu`,
  ).toEqual([]);
}

test('Kritik doldurma ekranı kritik WCAG erişilebilirlik ihlali içermez', async ({ page }) => {
  const err = watchErrors(page);
  await page.goto(`${FILL_URL}/a/demo-normal`);
  await assertHealthyScreen(page, 'doldurma/demo-normal');
  await assertNoCriticalA11y(page, 'doldurma/demo-normal');
  err.assertClean('a11y-fill');
});

test('Kritik panel ekranları (giriş, pano, anketler, ayarlar) kritik WCAG ihlali içermez', async ({ page }) => {
  const err = watchErrors(page, { ignore401: true });

  await setMockSession(page, { unauthenticated: true });
  await page.goto(`${PANEL_URL}/giris`);
  await assertHealthyScreen(page, 'panel/giris');
  await assertNoCriticalA11y(page, 'panel/giris');

  await setMockSession(page, { role: 'admin' });
  for (const yol of ['/', '/anketler', '/ayarlar']) {
    await page.goto(`${PANEL_URL}${yol}`);
    await assertHealthyScreen(page, `panel${yol}`);
    await assertNoCriticalA11y(page, `panel${yol}`);
  }

  err.assertClean('a11y-panel');
});
