import { expect, open, test } from './fixtures';

/*
  UX-01: a data table wider than the screen scrolls inside its card; the page
  itself never scrolls sideways. The visually hidden "Actions" header label is
  absolutely positioned, and before `.table-scroll` was made its containing
  block it escaped the scroller and widened the page — the Employees page at
  1014 px scrolled sideways by 32 px.
*/
const TABLE_PAGES = ['/admin/employees', '/admin/clients', '/members', '/content-plans', '/tasks?view=table', '/leads?view=table', '/posts?view=table'];

for (const width of [768, 1014, 1280]) {
  test(`tables scroll inside their card, never the page, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of TABLE_PAGES) {
      await open(page, path);
      await expect(page.locator('main table').first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });
}
