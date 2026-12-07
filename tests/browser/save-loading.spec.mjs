import { test, expect } from './fixtures.mjs';
import { PDFDocument } from 'pdf-lib';
test.use({ nativeSave: true });
async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([210, 297]).drawText('Local test');
  pdf.addPage([210, 297]);
  return {
    name: 'original.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  };
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__saveMode = 'normal';
    window.__pickerCalls = [];
    window.__closed = 0;
    window.__created = 0;
    window.__aborted = 0;
    const handle = () => ({
      name: 'Chosen by user.pdf',
      async createWritable() {
        window.__created++;
        return {
          async write(blob) {
            if (window.__saveMode === 'writeError')
              throw new Error('Disk unavailable');
            window.__saved = blob;
          },
          async close() {
            if (window.__saveMode === 'closePending')
              await new Promise((resolve) => (window.__finishClose = resolve));
            if (window.__saveMode === 'closeError')
              throw new Error('Could not finish saving');
            window.__closed++;
          },
          async abort() {
            window.__aborted++;
          },
        };
      },
    });
    window.showSaveFilePicker = async (options) => {
      window.__pickerCalls.push({
        ...options,
        active: navigator.userActivation.isActive,
      });
      if (window.__saveMode === 'cancel')
        throw new DOMException('Cancelled', 'AbortError');
      if (window.__saveMode === 'unsupported')
        throw new DOMException('Unavailable', 'NotSupportedError');
      if (window.__saveMode === 'pending')
        return new Promise(
          (resolve) => (window.__resolvePicker = () => resolve(handle())),
        );
      return handle();
    };
  });
});
test('native Save As receives default names from a click and writes locally to the chosen destination', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  await expect.poll(() => page.evaluate(() => window.__closed)).toBe(1);
  expect(await page.evaluate(() => window.__pickerCalls[0].suggestedName)).toBe(
    'extracted.pdf',
  );
  expect(await page.evaluate(() => window.__pickerCalls[0].active)).toBe(true);
  const bytes = await page.evaluate(async () =>
    Array.from(new Uint8Array(await window.__saved.arrayBuffer())),
  );
  expect((await PDFDocument.load(new Uint8Array(bytes))).getPageCount()).toBe(
    2,
  );
  await page.locator('.page-card').first().hover();
  await page
    .getByRole('button', { name: 'Rotate page 1 clockwise', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Download edited PDF', exact: true })
    .click();
  await expect.poll(() => page.evaluate(() => window.__closed)).toBe(2);
  expect(await page.evaluate(() => window.__pickerCalls[1].suggestedName)).toBe(
    'original (Edited).pdf',
  );
  await expect(
    page.getByLabel('PDF download name', { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.source-label')).toHaveText([
    'original.pdf',
    'original.pdf',
  ]);
});
test('cancelling Save As and write failures release processing ownership and allow retry', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page.evaluate(() => (window.__saveMode = 'cancel'));
  const button = page.getByRole('button', {
    name: 'Download selected pages as PDF',
    exact: true,
  });
  await button.click();
  await expect(button).toBeEnabled();
  expect(await page.evaluate(() => window.__created)).toBe(0);
  const retry = page.getByRole('link', {
    name: 'Download extracted.pdf',
    exact: true,
  });
  await expect(retry).toHaveCount(0);
  await page.evaluate(() => (window.__saveMode = 'normal'));
  await button.click();
  await expect(retry).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__closed)).toBe(1);
  await page.evaluate(() => (window.__saveMode = 'writeError'));
  await button.click();
  await expect(page.getByRole('alert')).toContainText(
    'Could not prepare or save downloads',
  );
  await expect(button).toBeEnabled();
  expect(await page.evaluate(() => window.__aborted)).toBe(1);
  await page.evaluate(() => (window.__saveMode = 'normal'));
  await button.click();
  await expect.poll(() => page.evaluate(() => window.__closed)).toBe(2);
});
test('Clear all cancels a pending native picker and a late choice never writes a file', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page.evaluate(() => (window.__saveMode = 'pending'));
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('status', { name: 'Preparing PDF downloads', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await page.evaluate(() => window.__resolvePicker());
  await expect(page.locator('.page-card')).toHaveCount(0);
  expect(await page.evaluate(() => window.__created)).toBe(0);
  await page.evaluate(() => (window.__saveMode = 'normal'));
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  await expect.poll(() => page.evaluate(() => window.__closed)).toBe(1);
});
test('split files and converted images open individual native save dialogs', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page
    .getByRole('button', {
      name: 'Split selected pages as individual PDFs',
      exact: true,
    })
    .click();
  await page
    .getByRole('link', { name: 'Download page-1.pdf', exact: true })
    .click();
  await expect.poll(() => page.evaluate(() => window.__closed)).toBe(1);
  expect(await page.evaluate(() => window.__pickerCalls[0].suggestedName)).toBe(
    'page-1.pdf',
  );
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  await page
    .getByRole('link', { name: 'Download original-page-1.png', exact: true })
    .click();
  await expect.poll(() => page.evaluate(() => window.__closed)).toBe(2);
  expect(await page.evaluate(() => window.__saved.type)).toBe('image/png');
});
test('unavailable native Save As falls back to browser downloads with the same default name', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page.evaluate(() => (window.__saveMode = 'unsupported'));
  const pending = page.waitForEvent('download');
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  expect((await pending).suggestedFilename()).toBe('extracted.pdf');
});
test('loading skeletons are accessible, disappear after loading, and respect reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/privacy/', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 850));
    await route.continue();
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  const loading = page.getByRole('status', {
    name: 'Loading legal information',
    exact: true,
  });
  await expect(loading).toBeVisible();
  await expect(loading.locator('.skeleton-shape').first()).toHaveCSS(
    'animation-name',
    'none',
  );
  await expect(loading).toHaveCount(0);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await expect(page.locator('.page-card canvas').first()).toBeVisible();
  await expect(page.locator('.page-card .skeleton-loading')).toHaveCount(0);
});

test('direct native saves never add secondary controls and failures can retry from the main button', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page.evaluate(() => (window.__saveMode = 'closePending'));
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  const link = page.getByRole('link', {
    name: 'Download extracted.pdf',
    exact: true,
  });
  await expect(link).toHaveCount(0);
  await expect(page.locator('.pdf-downloads .download-item')).toHaveCount(0);
  await expect(page.getByText('PDF saved', { exact: true })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => typeof window.__finishClose))
    .toBe('function');
  await page.evaluate(() => window.__finishClose());
  await expect(link).toHaveCount(0);
  await expect(page.getByText('PDF saved', { exact: true })).toHaveCount(0);
  await page.evaluate(() => (window.__saveMode = 'closeError'));
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  await expect(page.getByRole('alert')).toContainText(
    'Try the main download button again',
  );
  await expect(link).toHaveCount(0);
  await expect(page.getByText('PDF saved', { exact: true })).toHaveCount(0);
  await page.evaluate(() => (window.__saveMode = 'normal'));
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  await expect.poll(() => page.evaluate(() => window.__closed)).toBe(2);
  await expect(link).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
test('image export download buttons disappear after native saving and remain after browser-managed download', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  const first = page.getByRole('link', {
      name: 'Download original-page-1.png',
      exact: true,
    }),
    second = page.getByRole('link', {
      name: 'Download original-page-2.png',
      exact: true,
    });
  await expect(first).toHaveCSS('text-decoration-line', 'none');
  await first.click();
  await expect(first).toHaveCount(0);
  await expect(second).toBeVisible();
  await page.evaluate(() => (window.__saveMode = 'unsupported'));
  const pending = page.waitForEvent('download');
  await second.click();
  expect((await pending).suggestedFilename()).toBe('original-page-2.png');
  await expect(second).toBeVisible();
});

test('direct browser downloads never add a second download control or status underneath', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page.evaluate(() => (window.__saveMode = 'unsupported'));
  const button = page.getByRole('button', {
    name: 'Download selected pages as PDF',
    exact: true,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const pending = page.waitForEvent('download');
    await button.click();
    expect((await pending).suggestedFilename()).toBe('extracted.pdf');
    await expect(page.locator('.pdf-downloads .download-item')).toHaveCount(0);
    await expect(page.getByText(/Download requested/)).toHaveCount(0);
    await expect(page.getByText('PDF saved', { exact: true })).toHaveCount(0);
  }
});
