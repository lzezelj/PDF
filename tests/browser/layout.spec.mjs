import { test, expect } from './fixtures.mjs';
import { PDFDocument } from 'pdf-lib';

async function fixture(name = 'example.pdf') {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) {
    const p = pdf.addPage([210, 297]);
    p.drawText(`Page ${i + 1}`, { x: 20, y: 250, size: 18 });
  }
  return {
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  };
}
const noHorizontalOverflow = (page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

test('introduction and desktop workspace use the available width with consistent export panels', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(
    page.getByRole('heading', {
      name: 'Your files. Your browser.',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText('Your file is loaded into this browser only.', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Organize pages', exact: true }),
  ).toHaveCount(0);
  expect((await page.locator('.app-shell').boundingBox()).width).toBe(1440);
  await page.screenshot({
    path: testInfo.outputPath('desktop-upload.png'),
    fullPage: true,
  });
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await expect(
    page.getByRole('heading', { name: 'Organize pages', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.intro-copy')).toBeHidden();
  const files = await page.locator('.source-panel').boundingBox(),
    workspace = await page.locator('.split-panel').boundingBox();
  expect(files.x + files.width).toBeLessThan(workspace.x);
  expect(workspace.width).toBeGreaterThan(900);
  expect(Math.abs(files.y - workspace.y)).toBeLessThan(2);
  const pdf = await page
      .getByRole('region', { name: 'PDF export', exact: true })
      .boundingBox(),
    images = await page
      .getByRole('region', { name: 'Image conversion', exact: true })
      .boundingBox();
  expect(Math.abs(pdf.width - images.width)).toBeLessThan(1);
  expect(images.y).toBeGreaterThanOrEqual(pdf.y + pdf.height);
  expect(await noHorizontalOverflow(page)).toBe(true);
  await expect(page.locator('.page-card canvas').first()).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('desktop-workspace.png'),
    fullPage: true,
  });
});

for (const width of [320, 390, 768])
  test(`workspace fits ${width}px screens with long filenames and no horizontal page scroll`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    expect(await noHorizontalOverflow(page)).toBe(true);
    await page
      .locator('#pdf-files')
      .setInputFiles(
        await fixture(
          'A-very-long-document-filename-that-must-wrap-without-pushing-controls-outside-the-screen.pdf',
        ),
      );
    await expect(page.locator('.page-card')).toHaveCount(3);
    expect(await noHorizontalOverflow(page)).toBe(true);
    const workspace = await page.locator('.split-panel').boundingBox();
    expect(workspace.width).toBeGreaterThan(width * 0.9);
    if (width < 760) {
      await expect(page.locator('.source-panel')).not.toHaveAttribute(
        'open',
        '',
      );
      const pdf = await page
          .getByRole('region', { name: 'PDF export', exact: true })
          .boundingBox(),
        images = await page
          .getByRole('region', { name: 'Image conversion', exact: true })
          .boundingBox();
      expect(images.y).toBeGreaterThan(pdf.y);
    }
    if (width === 390)
      await page.screenshot({
        path: testInfo.outputPath('phone-workspace.png'),
        fullPage: true,
      });
  });

test('touch editor uses the full viewport with a swipeable tool strip and fitted page in portrait and landscape', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
    }),
    page = await context.newPage();
  try {
    await page.goto('/');
    await page.locator('#pdf-files').setInputFiles(await fixture());
    await page.getByRole('button', { name: 'Page 1 tools', exact: true }).tap();
    await page.getByRole('button', { name: 'Edit page 1', exact: true }).tap();
    const editor = page.getByRole('dialog', {
      name: 'Edit page 1',
      exact: true,
    });
    await expect(
      editor.getByRole('button', { name: 'Text', exact: true }),
    ).toBeEnabled();
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      await expect
        .poll(() =>
          editor.locator('.editor-canvas').evaluate((e) => {
            const p = e.querySelector('.text-stage').getBoundingClientRect(),
              r = e.getBoundingClientRect();
            return (
              e.scrollWidth <= e.clientWidth + 1 &&
              e.scrollHeight <= e.clientHeight + 1 &&
              p.left >= r.left - 1 &&
              p.right <= r.right + 1 &&
              p.top >= r.top - 1 &&
              p.bottom <= r.bottom + 1
            );
          }),
        )
        .toBe(true);
      const bounds = await editor.boundingBox(),
        canvas = await editor.locator('.editor-canvas').boundingBox();
      expect(bounds.width).toBe(viewport.width);
      expect(bounds.height).toBe(viewport.height);
      expect(canvas.height).toBeGreaterThan(
        viewport.height * (viewport.width < 500 ? 0.55 : 0.35),
      );
      expect(
        await editor
          .locator('.editor-control-groups')
          .evaluate((e) => e.scrollWidth > e.clientWidth),
      ).toBe(true);
      expect(await editor.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
        true,
      );
      if (viewport.width === 390)
        await page.screenshot({
          path: testInfo.outputPath('phone-editor.png'),
        });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await editor.getByRole('button', { name: 'Text', exact: true }).tap();
    await editor.locator('.text-stage').focus();
    await page.keyboard.press('Enter');
    await expect(
      editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
    ).toBeFocused();
  } finally {
    await context.close();
  }
});

test('mobile file controls reopen to show mixed-upload errors and remain keyboard accessible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles([
    await fixture(),
    {
      name: 'unreadable.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7 damaged'),
    },
  ]);
  await expect(
    page.getByRole('heading', { name: 'Organize pages', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('unreadable.pdf');
  const summary = page.locator('.source-summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.source-panel')).not.toHaveAttribute('open', '');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', {
      name: 'Restore original example.pdf',
      exact: true,
    }),
  ).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
});
