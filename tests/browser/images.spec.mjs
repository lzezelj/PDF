import { test, expect, takeDownload } from './fixtures.mjs';
import { PDFDocument, degrees, rgb } from 'pdf-lib';

async function image(
  page,
  type = 'image/png',
  name = 'transparent.png',
  width = 40,
  height = 20,
) {
  const bytes = await page.evaluate(
    async ({ type, width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ff0000';
      context.fillRect(width / 2, 0, width / 2, height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { type, width, height },
  );
  return { name, mimeType: type, buffer: Buffer.from(bytes) };
}
async function pixels(page, url) {
  return page.evaluate(async (url) => {
    const bitmap = new Image();
    bitmap.src = url;
    await bitmap.decode();
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const pixel = Array.from(context.getImageData(1, 1, 1, 1).data);
    return { width: canvas.width, height: canvas.height, pixel };
  }, url);
}
async function downloadedPdf(page) {
  const download = await takeDownload(page, 'extracted.pdf');
  const chunks = [];
  for await (const chunk of await download.createReadStream())
    chunks.push(chunk);
  return PDFDocument.load(Buffer.concat(chunks));
}

test('empty workspace shows upload and legal links; invalid images never open the workspace', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Organize pages' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Clear all', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Legal information' }),
  ).toBeVisible();
  await page.locator('#pdf-files').setInputFiles([
    { name: 'fake.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('GIF89a') },
    {
      name: 'broken.png',
      mimeType: 'image/png',
      buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]),
    },
  ]);
  await expect(page.getByRole('alert')).toContainText('fake.jpg');
  await expect(page.getByRole('alert')).toContainText('unreadable');
  await expect(page.locator('.page-card')).toHaveCount(0);
});

test('PNG to JPG uses chosen background, preserves dimensions, previews exports and supports PDF grouping', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await image(page));
  await expect(page.locator('.page-card')).toHaveCount(1);
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  await expect(page.locator('#image-format option')).toHaveText(['PNG', 'JPG']);
  await page.getByLabel('JPG background colour').fill('#00ff00');
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  const link = page.getByRole('link', {
    name: 'Download transparent-page-1.jpg',
    exact: true,
  });
  await expect(link).toBeVisible();
  const output = await pixels(page, await link.getAttribute('href'));
  expect(output.width).toBe(40);
  expect(output.height).toBe(20);
  expect(output.pixel[0]).toBeLessThan(12);
  expect(output.pixel[1]).toBeGreaterThan(240);
  expect(output.pixel[3]).toBe(255);
  await expect(
    page.getByAltText('Converted preview: transparent-page-1.jpg'),
  ).toBeVisible();
  await page.locator('.page-card').hover();
  await page
    .getByRole('button', { name: /Rotate.*clockwise/i })
    .first()
    .click();
  await expect(link).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  await expect(link).toBeVisible();
  expect(await pixels(page, await link.getAttribute('href'))).toMatchObject({
    width: 20,
    height: 40,
  });
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  const pdf = await downloadedPdf(page);
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getWidth()).toBe(40);
  expect(pdf.getPage(0).getRotation().angle).toBe(90);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page.locator('.image-downloads img')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Organize pages' }),
  ).toHaveCount(0);
});

test('JPG converts to PNG; mixed images create combined or separate PDFs in reordered workspace order', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .locator('#pdf-files')
    .setInputFiles([
      await image(page, 'image/jpeg', 'photo.jpg'),
      await image(page, 'image/png', 'second.png', 60, 30),
    ]);
  await expect(page.locator('.page-card')).toHaveCount(2);
  await page
    .locator('#split-document')
    .selectOption({ label: 'photo.jpg (1 pages)' });
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  await expect(page.locator('#image-format option')).toHaveText(['PNG', 'JPG']);
  await page.getByRole('button', { name: 'Export images' }).click();
  await expect(
    page.getByRole('link', { name: 'Download photo-page-1.png' }),
  ).toBeVisible();
  await page.locator('#split-document').selectOption('');
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  const first = page.getByRole('button', { name: 'Page 1', exact: true });
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.page-card.dragging')).toHaveCount(1);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.keyboard.press('ArrowRight');
  const secondKey = await page
    .locator('.page-card')
    .nth(1)
    .getAttribute('data-page-key');
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: `was moved over droppable area ${secondKey}.` }),
  ).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('.page-label')).toHaveText([/Page 2$/, /Page 1$/]);
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  expect(
    (await downloadedPdf(page)).getPages().map((page) => page.getWidth()),
  ).toEqual([60, 40]);

  await page
    .getByRole('button', {
      name: 'Split selected pages as individual PDFs',
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('link', { name: 'Download document-2-page-1.pdf' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Download document-1-page-1.pdf' }),
  ).toBeVisible();
});

test('oversized PDF image export fails clearly without partial downloads', async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  pdf.addPage([72, 72]);
  pdf.addPage([5000, 5000]);
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles({
    name: 'large.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  await page.getByRole('button', { name: 'Export images' }).click();
  await expect(page.getByRole('alert')).toContainText('20 megapixel');
  await expect(page.locator('.image-downloads a')).toHaveCount(0);
});

test('PDF pages export at 150 DPI with source and workspace rotation applied', async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  const source = pdf.addPage([72, 144]);
  source.setRotation(degrees(90));
  source.drawRectangle({
    x: 0,
    y: 0,
    width: 72,
    height: 144,
    color: rgb(1, 0, 0),
  });
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles({
    name: 'source.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  await page.getByRole('button', { name: 'Export images' }).click();
  const link = page.getByRole('link', { name: 'Download source-page-1.png' });
  await expect(link).toBeVisible();
  expect(await pixels(page, await link.getAttribute('href'))).toMatchObject({
    width: 300,
    height: 150,
  });
  await page.locator('.page-card').hover();
  await page
    .getByRole('button', { name: /Rotate.*clockwise/i })
    .first()
    .click();
  await expect(link).toHaveCount(0);
  await page.getByRole('button', { name: 'Export images' }).click();
  await expect(link).toBeVisible();
  expect(await pixels(page, await link.getAttribute('href'))).toMatchObject({
    width: 150,
    height: 300,
  });
  await page.locator('#image-format').selectOption('jpg');
  await page.getByRole('button', { name: 'Export images' }).click();
  await expect(
    page.getByRole('link', { name: 'Download source-page-1.jpg' }),
  ).toBeVisible();
});

test('PDF PNG exports keep white paper and painted backgrounds while native PNG retains transparency', async ({
  page,
}) => {
  const pdf = await PDFDocument.create();
  pdf.addPage([72, 72]).drawText('No background', { x: 5, y: 30, size: 8 });
  pdf.addPage([72, 72]).drawRectangle({
    x: 0,
    y: 0,
    width: 72,
    height: 72,
    color: rgb(0.1, 0.3, 0.7),
  });
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles({
    name: 'paper.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  const blank = page.getByRole('link', {
      name: 'Download paper-page-1.png',
      exact: true,
    }),
    painted = page.getByRole('link', {
      name: 'Download paper-page-2.png',
      exact: true,
    });
  await expect(blank).toBeVisible();
  const paper = (await pixels(page, await blank.getAttribute('href'))).pixel;
  for (const channel of paper.slice(0, 3))
    expect(channel).toBeGreaterThanOrEqual(253);
  expect(paper[3]).toBe(255);
  await expect(painted).toBeVisible();
  const color = (await pixels(page, await painted.getAttribute('href'))).pixel;
  expect(Math.abs(color[0] - 26)).toBeLessThanOrEqual(2);
  expect(Math.abs(color[1] - 77)).toBeLessThanOrEqual(2);
  expect(Math.abs(color[2] - 179)).toBeLessThanOrEqual(2);
  expect(color[3]).toBe(255);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await page.locator('#pdf-files').setInputFiles(await image(page));
  await page.locator('#image-format').selectOption('png');
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  const transparent = page.getByRole('link', {
    name: 'Download transparent-page-1.png',
    exact: true,
  });
  await expect(transparent).toBeVisible();
  expect(
    (await pixels(page, await transparent.getAttribute('href'))).pixel[3],
  ).toBe(0);
});
