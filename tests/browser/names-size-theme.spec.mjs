import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { formatFileSize } from '../../src/shared/formatFileSize.ts';

async function fixture() {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++)
    pdf
      .addPage([210, 297])
      .drawText(`Original page ${i + 1}`, { x: 20, y: 240 });
  return {
    name: 'original.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  };
}

test('output names are chosen before generation without renaming workspace originals', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await expect(page.getByRole('button', { name: /^Rename / })).toHaveCount(0);
  await page
    .getByLabel('PDF download name', { exact: true })
    .fill('Budget.pdf');
  await page
    .getByRole('button', { name: 'Generate PDFs', exact: true })
    .click();
  await expect(
    page.getByRole('link', { name: 'Download Budget.pdf', exact: true }),
  ).toBeVisible();
  await page
    .getByLabel('Download name for Budget.pdf', { exact: true })
    .fill('Final copy.pdf');
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('link', { name: 'Download Final copy.pdf', exact: true })
    .click();
  expect((await downloading).suggestedFilename()).toBe('Final copy.pdf');
  await page.locator('#page-action').selectOption('pages');
  await page
    .getByRole('button', { name: 'Generate PDFs', exact: true })
    .click();
  await expect(
    page.getByRole('link', { name: 'Download Budget-page-1.pdf', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.source-label')).toHaveText([
    'original.pdf',
    'original.pdf',
    'original.pdf',
  ]);
  await page.locator('.page-card').first().hover();
  await page
    .getByRole('button', { name: 'Delete page 1', exact: true })
    .click();
  await expect(page.locator('.page-card')).toHaveCount(2);
  await page
    .getByLabel('PDF download name', { exact: true })
    .fill('Edited-final.pdf');
  const automatic = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download edited PDF', exact: true })
    .click();
  expect((await automatic).suggestedFilename()).toBe('Edited-final.pdf');
  await page
    .getByLabel('Image download name', { exact: true })
    .fill('Pictures');
  await page
    .getByRole('button', { name: 'Generate PNG images', exact: true })
    .click();
  await expect(
    page.getByRole('link', {
      name: 'Download Pictures-page-1.png',
      exact: true,
    }),
  ).toBeVisible();
});

test('deletion size comes from serialized PDF bytes and Undo restores the original size', async ({
  page,
}) => {
  const file = await fixture();
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(file);
  await expect(page.locator('.document-info')).toContainText(
    formatFileSize(file.buffer.length).replace(',', '.'),
  );
  await page.locator('.page-card').first().hover();
  await page
    .getByRole('button', { name: 'Delete page 1', exact: true })
    .click();
  await expect(page.locator('.page-card')).toHaveCount(2);
  await expect(page.locator('.document-info')).toContainText('edited PDF');
  await page
    .getByRole('button', { name: 'Download edited PDF', exact: true })
    .click();
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('link', { name: 'Download original (Edited).pdf', exact: true })
    .click();
  const bytes = await readFile(await (await downloading).path());
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
  await expect(page.locator('.document-info')).toContainText(
    `${formatFileSize(bytes.length).replace(',', '.')} edited PDF`,
  );
  await expect(page.locator('.document-info')).toContainText(
    `Original ${formatFileSize(file.buffer.length).replace(',', '.')}`,
  );
  await page
    .getByRole('group', { name: 'Workspace history', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(page.locator('.document-info')).not.toContainText('edited PDF');
  await expect(page.locator('.page-card')).toHaveCount(3);
});

test('dark blue landing explains local file loading and renders without overflow', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page).toHaveTitle('PDF toolkit');
  await expect(
    page.getByRole('heading', { name: 'PDF toolkit', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Your file is loaded into this browser only.', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    'rgb(13, 16, 24)',
  );
  const intro = await page.locator('.site-intro').boundingBox(),
    upload = await page.locator('.file-organizer').boundingBox();
  expect(Math.abs(intro.y - upload.y)).toBeLessThan(2);
  for (const width of [390, 1440, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    if (width > 900) {
      const panel = await page.locator('.site-intro').boundingBox();
      const picker = await page.locator('.file-organizer').boundingBox();
      expect(panel.width).toBeLessThanOrEqual(704);
      expect(picker.x - (panel.x + panel.width)).toBeLessThanOrEqual(17);
    }
    const explanation = await page.locator('.intro-copy').boundingBox();
    for (const selector of ['.site-brand', '.local-badge']) {
      const header = await page.locator(selector).boundingBox();
      expect(header.y + header.height).toBeLessThanOrEqual(explanation.y);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({
    path: testInfo.outputPath('blue-landing.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('blue-mobile.png'),
    fullPage: true,
  });
});
