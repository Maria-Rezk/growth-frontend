import { expect, open, test } from './fixtures';

/*
  Guard for the UX-06 defect class in the create forms for leads, posts and
  campaigns. In the task form, an error appearing under an empty required
  field on blur pushed the controls below it down between mouse-down and
  mouse-up, and the click was lost. Investigated here on 3 December 2026:
  these three forms also show their error on blur, but the click on a
  control below (the attachments Link / Note switch) is NOT lost — at the
  default and a tall window, and even when pressed 3 px below the button's
  top edge. These dialogs are vertically centred, so an error grows them
  about evenly up and down and the controls below barely move. No code
  change was made; these tests keep it that way, and pin that each form
  still shows its required-field error on submit.
*/
const FORMS = [
  { name: 'New lead', path: '/leads', open: 'New lead', field: '#lead-name', error: /name/i, submit: /^Create lead$|^Save lead$|^Add lead$/ },
  { name: 'New post', path: '/posts', open: 'New post', field: '#post-title', error: /title/i, submit: /^Create (post|draft)$|^Save draft$/ },
  { name: 'New campaign', path: '/campaigns', open: 'New campaign', field: '#campaign-name', error: /name/i, submit: /^Create campaign$/ },
] as const;

for (const form of FORMS) {
  test(`${form.name}: a click below the empty first field is not lost`, async ({ page }) => {
    // Tall enough that the whole form fits without scrolling, so no scroll anchoring hides a shift.
    await page.setViewportSize({ width: 1440, height: 1600 });
    await open(page, form.path);
    await page.getByRole('button', { name: form.open, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator(form.field).focus();
    const note = dialog.getByRole('button', { name: 'Note', exact: true });
    const box = await note.boundingBox();
    // Near the top edge, where a real pointer often lands: any shift moves the button out from under it.
    await note.click({ position: { x: (box?.width ?? 20) / 2, y: 3 } });
    await expect(note).toHaveAttribute('aria-pressed', 'true');
  });

  test(`${form.name}: submitting with the field empty still shows its error`, async ({ page }) => {
    await open(page, form.path);
    await page.getByRole('button', { name: form.open, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: form.submit }).click();
    await expect(dialog.locator('.field__error').filter({ hasText: form.error }).first()).toBeVisible();
  });
}
