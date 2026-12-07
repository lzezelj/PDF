import { test, expect } from './fixtures.mjs';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
async function pdfFile(page, pages = 2) {
  const jpeg = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 480;
    const c = canvas.getContext('2d');
    const image = c.createImageData(720, 480);
    let seed = 1;
    for (let i = 0; i < image.data.length; i += 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      image.data[i] = seed & 255;
      image.data[i + 1] = (seed >>> 8) & 255;
      image.data[i + 2] = (seed >>> 16) & 255;
      image.data[i + 3] = 255;
    }
    c.putImageData(image, 0, 0);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 1),
    );
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  // The canvas encoder may include an ICC profile. This fixture intentionally
  // exercises the supported ordinary DeviceRGB path; production skips profiles.
  const raw = new Uint8Array(jpeg),
    parts = [raw.slice(0, 2)];
  let offset = 2;
  while (offset < raw.length) {
    const start = offset;
    if (raw[offset++] !== 255) throw new Error('Invalid fixture JPEG');
    const marker = raw[offset++];
    if (marker === 218 || marker === 217) {
      parts.push(raw.slice(start));
      break;
    }
    const length = raw[offset] * 256 + raw[offset + 1],
      end = offset + length;
    if (marker !== 225 && marker !== 226) parts.push(raw.slice(start, end));
    offset = end;
  }
  const ordinary = new Uint8Array(
    parts.reduce((size, part) => size + part.length, 0),
  );
  let position = 0;
  for (const part of parts) {
    ordinary.set(part, position);
    position += part.length;
  }
  const pdf = await PDFDocument.create();
  const image = await pdf.embedJpg(ordinary);
  for (let i = 0; i < pages; i++) {
    const p = pdf.addPage([360, 300]);
    p.drawImage(image, { x: 0, y: 0, width: 360, height: 240 });
    p.drawText(`Searchable text ${i + 1}`, { x: 10, y: 270, size: 12 });
  }
  return {
    name: 'photo.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  };
}
async function readCompressed(page) {
  const download = page.waitForEvent('download');
  await page
    .getByRole('link', { name: 'Download compressed PDF', exact: true })
    .click();
  return readFile(await (await download).path());
}
test('target compression recompresses JPEG pictures while keeping searchable text, then supports both page scopes', async ({
  page,
}) => {
  await page.goto('/');
  const file = await pdfFile(page);
  await page.locator('#pdf-files').setInputFiles(file);
  await page
    .getByLabel('Compression target size', { exact: true })
    .fill(String(file.buffer.length / 2000));
  await page.getByLabel('Compression size unit').selectOption('kb');
  await page.getByRole('button', { name: 'Compress PDF', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Download compressed PDF', exact: true }),
  ).toBeVisible();
  const bytes = await readCompressed(page);
  expect(bytes.length).toBeLessThan(file.buffer.length);
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(2);
  const contents = pdf.getPage(0).node.Contents();
  const ops = Array.from({ length: contents.size() }, (_, i) =>
    Buffer.from(
      decodePDFRawStream(pdf.context.lookup(contents.get(i))).decode(),
    ).toString(),
  ).join('');
  expect(ops.toLowerCase()).toContain(
    Buffer.from('Searchable text 1').toString('hex'),
  );
  expect(
    pdf.getPage(0).node.Resources().lookup(PDFName.of('Font')).keys().length,
  ).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await page.getByRole('button', { name: 'Page 2', exact: true }).click();
  await page.getByLabel('Pages to compress').selectOption('selected');
  await page.getByRole('button', { name: 'Compress PDF', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Download compressed PDF', exact: true }),
  ).toBeVisible();
  expect(
    (await PDFDocument.load(await readCompressed(page))).getPageCount(),
  ).toBe(1);
});
test('compression validates target and selection, reports impossible targets honestly, and clears outputs on changes', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await pdfFile(page));
  await page.getByRole('button', { name: 'Compress PDF', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(
    'target size greater than zero',
  );
  await page
    .getByLabel('Compression target size', { exact: true })
    .fill('0.001');
  await page.getByLabel('Compression size unit').selectOption('kb');
  await page.getByRole('button', { name: 'Compress PDF', exact: true }).click();
  await expect(page.getByText(/Target not reached/)).toBeVisible();
  await page.getByLabel('Pages to compress').selectOption('selected');
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await page.getByRole('button', { name: 'Compress PDF', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(
    'Select at least one page',
  );
  await expect(
    page.getByRole('link', { name: 'Download compressed PDF', exact: true }),
  ).toHaveCount(0);
});
test('image exports fill rows from left to right and wrap without overflowing on narrow screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 6; i++) pdf.addPage([72, 96]);
  await page.locator('#pdf-files').setInputFiles({
    name: 'gallery.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  const cards = page.locator('.image-downloads li');
  await expect(cards).toHaveCount(6);
  const boxes = await cards.evaluateAll((items) =>
    items.map((item) => {
      const r = item.getBoundingClientRect();
      return { x: r.x, y: r.y, right: r.right };
    }),
  );
  expect(boxes[1].y).toBeCloseTo(boxes[0].y, 0);
  expect(boxes[1].x).toBeGreaterThan(boxes[0].x);
  expect(boxes[5].y).toBeGreaterThan(boxes[0].y);
  const grid = await page.locator('.image-downloads').boundingBox();
  const lastInRow = boxes
    .filter((box) => Math.abs(box.y - boxes[0].y) < 1)
    .at(-1);
  expect(lastInRow.right).toBeCloseTo(grid.x + grid.width, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const narrow = await cards.evaluateAll((items) =>
    items.map((item) => item.getBoundingClientRect().y),
  );
  expect(narrow[1]).toBeGreaterThan(narrow[0]);
});

test('compression owns the shared processing guard and releases it on Cancel or Clear all', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const Native = Worker;
    window.__compressStarts = 0;
    window.Worker = class extends Native {
      postMessage(value, ...args) {
        if (String(this.url ?? '').includes('compress.worker')) {
          window.__compressStarts++;
          return;
        }
        return super.postMessage(value, ...args);
      }
      constructor(url, ...args) {
        super(url, ...args);
        this.url = String(url);
      }
    };
  });
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await pdfFile(page));
  await page
    .getByLabel('Compression target size', { exact: true })
    .fill('0.01');
  const button = page.getByRole('button', {
    name: 'Compress PDF',
    exact: true,
  });
  await button.evaluate((button) => {
    button.click();
    button.click();
  });
  await expect.poll(() => page.evaluate(() => window.__compressStarts)).toBe(1);
  await expect(page.locator('#pdf-files')).toBeDisabled();
  await expect(
    page.getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    }),
  ).toBeDisabled();
  await page
    .getByRole('button', { name: 'Cancel compression', exact: true })
    .click();
  await expect(page.locator('#pdf-files')).toBeEnabled();
  await button.click();
  await expect.poll(() => page.evaluate(() => window.__compressStarts)).toBe(2);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page.locator('#pdf-files')).toBeEnabled();
  await expect(
    page.getByRole('region', { name: 'PDF compression', exact: true }),
  ).toHaveCount(0);
});
