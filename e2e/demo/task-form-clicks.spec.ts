import { expect, open, test } from './fixtures';

/*
  UX-06: on the New task form, a click on a control below an empty Title was
  lost. Leaving Title fired its "Task title is required." error on blur; the
  message pushed everything below it down between mouse-down and mouse-up,
  so the release landed on something else and the click never happened.
  "Add steps" did nothing; a type chip stayed unticked. The form now shows
  its errors from the first Create / Save attempt onward, so moving between
  fields never shifts the controls under the pointer.
*/
async function newTask(page: import('@playwright/test').Page) {
  await open(page, '/tasks');
  await page.getByRole('button', { name: 'New task' }).click();
  const form = page.getByRole('dialog');
  await expect(form.locator('#task-title')).toBeVisible();
  return form;
}

test('"Add steps" works straight after leaving an empty Title', async ({ page }) => {
  const form = await newTask(page);
  await form.locator('#task-title').focus();
  await form.getByRole('button', { name: 'Add steps', exact: true }).click();
  await expect(form.getByLabel('Person 1 on step 1', { exact: true })).toBeVisible();
  await expect(form.locator('#task-assignee')).toHaveCount(0);
});

test('a type chip ticks straight after leaving an empty Title', async ({ page }) => {
  const form = await newTask(page);
  await form.locator('#task-title').focus();
  await form.getByRole('checkbox', { name: 'Design', exact: true }).click();
  await expect(form.getByRole('checkbox', { name: 'Design', exact: true })).toBeChecked();
});

test('the title error still shows on Create, and then follows typing', async ({ page }) => {
  const form = await newTask(page);
  await form.getByRole('button', { name: 'Create task' }).click();
  await expect(form.getByText('Task title is required.')).toBeVisible();
  await form.locator('#task-title').fill('Hero banner');
  await expect(form.getByText('Task title is required.')).toHaveCount(0);
  await form.locator('#task-title').fill('');
  await expect(form.getByText('Task title is required.')).toBeVisible();
});
