import { expect, open, test } from './fixtures';

/*
  UX-03: the Campaigns list kept its status and search filters in component
  state, so opening a campaign and pressing Back reset them, and a filtered
  list could not be shared. They live in the URL now, as on Tasks, Posts and
  Leads.
*/
test('campaign filters are kept in the URL and survive opening a campaign and going back', async ({ page }) => {
  await open(page, '/campaigns');
  await page.getByLabel('Status', { exact: true }).selectOption('ACTIVE');
  await page.locator('#campaign-search').fill('Summer');
  await expect(page).toHaveURL(/status=ACTIVE/);
  await expect(page).toHaveURL(/search=Summer/);

  const row = page.getByRole('row', { name: /Summer Laser Offer Campaign/ });
  await expect(row).toBeVisible();
  await row.getByRole('link', { name: 'Summer Laser Offer Campaign' }).click();
  await expect(page).toHaveURL(/\/campaigns\/campaign-1$/);

  await page.goBack();
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('ACTIVE');
  await expect(page.locator('#campaign-search')).toHaveValue('Summer');
  await expect(page.getByRole('row', { name: /Summer Laser Offer Campaign/ })).toBeVisible();
});

test('a filtered campaign list opens from a link', async ({ page }) => {
  await open(page, '/campaigns?status=COMPLETED');
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('COMPLETED');
  await expect(page.getByRole('row', { name: /Summer Laser Offer Campaign/ })).toHaveCount(0);
});
