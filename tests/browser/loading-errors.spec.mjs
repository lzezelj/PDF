import { test, expect } from './fixtures.mjs';
import { PDFDocument } from 'pdf-lib';
async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([210, 297]).drawText('Ready page');
  pdf.addPage([210, 297]);
  return {
    name: 'ready.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  };
}
test('upload keeps the old screen, delays skeletons for 500ms, and reveals prepared thumbnails together', async ({
  page,
}) => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  await page.route('**/assets/inspect.worker-*.js', async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/');
  await page.evaluate(() => {
    window.__firstWorkspace = null;
    new MutationObserver(() => {
      const workspace = document.querySelector('.has-documents');
      if (workspace && !window.__firstWorkspace) {
        const canvas = workspace.querySelector('.page-card canvas');
        window.__firstWorkspace = {
          canvas: !!canvas,
          width: canvas?.width ?? 0,
          alpha: canvas
            ? canvas.getContext('2d').getImageData(1, 1, 1, 1).data[3]
            : 0,
        };
      }
    }).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  });
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page.waitForTimeout(150);
  await expect(page.locator('.intro-copy')).toBeVisible();
  await expect(page.locator('.has-documents')).toHaveCount(0);
  await expect(page.locator('.skeleton-loading')).toHaveCount(0);
  await expect(
    page.getByRole('status', { name: 'Checking files locally', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.intro-copy')).toBeVisible();
  release();
  await expect(page.locator('.page-card canvas').first()).toBeVisible();
  const initial = await page.evaluate(() => window.__firstWorkspace);
  expect(initial.canvas).toBe(true);
  expect(initial.width).toBeGreaterThan(0);
  expect(initial.alpha).toBe(255);
  await expect(page.locator('.page-card')).toHaveCount(2);
  await expect(page.locator('.skeleton-loading')).toHaveCount(0);
});
test('quick legal loading never inserts a skeleton into the page', async ({
  page,
}) => {
  await page.route('**/privacy/', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 80));
    await route.continue();
  });
  await page.goto('/');
  await page.evaluate(() => {
    window.__skeletonSeen = false;
    new MutationObserver(() => {
      if (document.querySelector('.skeleton-loading'))
        window.__skeletonSeen = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('heading', { name: 'Privacy policy', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.__skeletonSeen)).toBe(false);
});
test('unsupported drops and invalid editor values show useful errors without losing valid text', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('.file-drop').evaluate((element) =>
    element.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer: new DataTransfer(),
      }),
    ),
  );
  await expect(page.getByRole('alert')).toContainText(
    'rather than a folder or link',
  );
  await page
    .getByRole('button', { name: 'Dismiss errors', exact: true })
    .click();
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page.locator('.page-card').first().hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Edit page 1', exact: true });
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.getByRole('group', { name: 'Page text boxes' }).focus();
  await page.keyboard.press('Enter');
  const input = editor.getByRole('textbox', {
    name: 'Text box 1',
    exact: true,
  });
  await input.fill('Keep this');
  await editor.getByLabel('Font size', { exact: true }).fill('999');
  await expect(editor.getByRole('alert')).toContainText('between 8 and 144');
  await expect(input).toHaveText('Keep this');
  await editor.getByLabel('Font size', { exact: true }).fill('24');
  await expect(editor.getByRole('alert')).toHaveCount(0);
  await input.fill('a'.repeat(1001));
  await expect(editor.getByRole('alert')).toContainText('1,000 characters');
  await expect(input).toHaveText('a'.repeat(1000));
});
test('broken preview preparation rejects the file with an error and leaves the original screen usable', async ({
  page,
}) => {
  await page.route('**/assets/preview-*.js', (route) => route.abort());
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await expect(page.getByRole('alert')).toContainText('Could not prepare');
  await expect(page.locator('.has-documents')).toHaveCount(0);
  await expect(page.locator('#pdf-files')).toBeEnabled();
  await expect(page.locator('.intro-copy')).toBeVisible();
});
