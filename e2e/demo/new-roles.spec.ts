import type { Locator, Page } from '@playwright/test';
import { expect, open, test } from './fixtures';

/*
  The five roles added on 30 Nov 2026 — VIDEO_EDITOR, VIDEOGRAPHER (backend
  5b962b8), SUPPORTER, MARKETING_MANAGER, SOFTWARE_DEVELOPER (144564a) — in
  the real pickers: the invitation form, a member's role checklist, and the
  task-role dropdown of a step. Permissions are covered by the unit tests
  (roleMatrix.test.tsx, permissions.test.ts) and the stubbed-API suite
  (e2e/sync/client-file-access.spec.ts); this proves the options reach the
  screen and save.
*/

const dialog = (page: Page): Locator => page.getByRole('dialog');
/* Set by playwright.config.ts from E2E_NEW_ROLES: whether this run's build offers the new roles. */
const ROLES_ON = process.env.E2E_NEW_ROLES !== 'false';

const NEW_ROLES = [
  { value: 'SUPPORTER', company: 'Supporter', task: 'Supporter' },
  { value: 'MARKETING_MANAGER', company: 'Marketing manager', task: 'Marketing Manager' },
  { value: 'VIDEO_EDITOR', company: 'Video editor', task: 'Video Editor' },
  { value: 'VIDEOGRAPHER', company: 'Videographer', task: 'Videographer' },
  { value: 'SOFTWARE_DEVELOPER', company: 'Software developer', task: 'Software Developer' },
];

test.describe('new roles — the API takes them (5b962b8, 144564a)', () => {
  test.skip(!ROLES_ON, 'New roles are off for this run (E2E_NEW_ROLES=false).');

  test('the invitation form offers all five and creates an invitation as Software developer', async ({ page }) => {
    await open(page, '/members');
    await page.getByRole('button', { name: 'Invite member' }).click();
    const role = dialog(page).getByLabel('Role');
    for (const { value, company } of NEW_ROLES) {
      await expect(role.locator(`option[value="${value}"]`)).toHaveText(company);
    }

    await dialog(page).getByLabel('Full name').fill('Dev Developer');
    await dialog(page).getByLabel('Email').fill('dev-developer@example.test');
    await role.selectOption('SOFTWARE_DEVELOPER');
    await dialog(page).getByRole('button', { name: 'Create invitation' }).click();
    await expect(dialog(page).getByText('Share this link now')).toBeVisible();
  });

  test('a member can be given Supporter and Video editor from the roles checklist', async ({ page }) => {
    await open(page, '/members');
    await page.getByRole('button', { name: 'Change roles for Demo Designer' }).click();
    const roles = page.getByRole('group', { name: 'Roles for Demo Designer' });
    const agency = roles.getByRole('group', { name: 'Agency team' });
    for (const { company } of NEW_ROLES) {
      await expect(agency.getByRole('checkbox', { name: company })).toBeVisible();
    }
    await expect(roles.getByRole('group', { name: "The client's own people" }).getByRole('checkbox')).toHaveCount(2);

    // Controlled by the saved member: each box ticks once the API has answered.
    for (const name of ['Video editor', 'Supporter']) {
      await agency.getByRole('checkbox', { name }).click();
      await expect(agency.getByRole('checkbox', { name })).toBeChecked();
    }
    await page.getByRole('button', { name: 'Done' }).click();
    const pills = page.getByRole('button', { name: 'Change roles for Demo Designer' });
    await expect(pills).toContainText('Video editor');
    await expect(pills).toContainText('Supporter');
  });

  test('a task step offers all five task roles', async ({ page }) => {
    await open(page, '/tasks');
    await page.getByRole('button', { name: 'New task' }).click();
    const form = dialog(page);
    await form.locator('#task-title').fill('Launch site: build and shoot');
    await form.getByRole('button', { name: 'Add steps' }).click();
    const person = form.getByLabel('Person 1 on step 1', { exact: true });
    await expect(person).toBeVisible();
    await person.selectOption('demo-designer');
    const role = form.getByLabel('Role of person 1 on step 1', { exact: true });
    for (const { value, task } of NEW_ROLES) {
      await expect(role.locator(`option[value="${value}"]`)).toHaveText(task);
    }
    await role.selectOption('SOFTWARE_DEVELOPER');
    await expect(role).toHaveValue('SOFTWARE_DEVELOPER');
  });
});

test.describe('new roles — before the API takes them (production default)', () => {
  test.skip(ROLES_ON, 'New roles are on for this run; run with E2E_NEW_ROLES=false.');

  test('no picker offers any of the five, so nothing an older API would refuse is sent', async ({ page }) => {
    await open(page, '/members');
    await page.getByRole('button', { name: 'Invite member' }).click();
    const role = dialog(page).getByLabel('Role');
    for (const { value } of NEW_ROLES) await expect(role.locator(`option[value="${value}"]`)).toHaveCount(0);
    await expect(role.locator('option[value="ART_DIRECTOR"]')).toHaveCount(1);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('button', { name: 'Change roles for Demo Designer' }).click();
    const checklist = page.getByRole('group', { name: 'Roles for Demo Designer' });
    for (const { company } of NEW_ROLES) await expect(checklist.getByRole('checkbox', { name: company })).toHaveCount(0);
    await expect(checklist.getByRole('checkbox', { name: 'Designer' })).toBeChecked();
    await page.getByRole('button', { name: 'Done' }).click();

    await open(page, '/tasks');
    await page.getByRole('button', { name: 'New task' }).click();
    const form = dialog(page);
    await form.locator('#task-title').fill('Old API check');
    await form.getByRole('button', { name: 'Add steps' }).click();
    const taskRole = form.getByLabel('Role of person 1 on step 1', { exact: true });
    await expect(taskRole).toBeVisible();
    for (const { value } of NEW_ROLES) await expect(taskRole.locator(`option[value="${value}"]`)).toHaveCount(0);
    await expect(taskRole.locator('option[value="DESIGNER"]')).toHaveCount(1);
  });
});
