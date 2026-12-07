import { test, expect } from './fixtures.mjs';
import { PDFDocument } from 'pdf-lib';

test('production policy permits local processing without uploads, storage, or retained resources after clearing', async ({
  context,
  page,
}) => {
  const canary = 'LOCAL_DOCUMENT_CONTENT_697102';
  const requests = [];
  const consoleMessages = [];
  context.on('request', (request) =>
    requests.push({
      url: request.url(),
      method: request.method(),
      body: request.postData(),
    }),
  );
  page.on('console', (message) => consoleMessages.push(message.text()));
  await context.addInitScript(() => {
    const activeWorkers = new Set();
    const urls = new Set();
    const violations = [];
    const OriginalWorker = window.Worker;
    window.Worker = class extends OriginalWorker {
      constructor(...args) {
        super(...args);
        activeWorkers.add(this);
      }
      terminate() {
        activeWorkers.delete(this);
        super.terminate();
      }
    };
    const createUrl = URL.createObjectURL.bind(URL);
    const revokeUrl = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = createUrl(blob);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revokeUrl(url);
    };
    document.addEventListener('securitypolicyviolation', (event) =>
      violations.push(event.violatedDirective),
    );
    window.__privacyCheck = { activeWorkers, urls, violations };
  });
  const response = await page.goto('/');
  const headers = await response.allHeaders();
  expect(headers['content-security-policy']).toContain("default-src 'none'");
  expect(headers['content-security-policy']).toContain(
    "frame-ancestors 'none'",
  );
  expect(headers['content-security-policy']).not.toContain(
    "script-src 'self' 'unsafe-eval'",
  );
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');

  const pdf = await PDFDocument.create();
  pdf.addPage().drawText(canary);
  pdf.addPage();
  const buffer = Buffer.from(await pdf.save());
  await page.locator('#pdf-files').setInputFiles([
    { name: `private-${canary}.pdf`, mimeType: 'application/pdf', buffer },
    { name: 'another-private.pdf', mimeType: 'application/pdf', buffer },
  ]);
  await expect(page.locator('.page-card')).toHaveCount(4);
  await page.locator('.page-grid').scrollIntoViewIfNeeded();
  await expect(page.locator('.page-grid canvas')).toHaveCount(4);
  await page.locator('.page-card').first().hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.getByRole('group', { name: 'Page text boxes' }).focus();
  await page.keyboard.press('Enter');
  await editor
    .getByRole('textbox', { name: 'Text box 1', exact: true })
    .fill(canary);
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await editor
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Merge PDFs', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Download merged PDF', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__privacyCheck.activeWorkers.size))
    .toBe(0);
  await expect
    .poll(() => page.evaluate(() => window.__privacyCheck.urls.size))
    .toBe(0);

  // Exercise image import, worker encoding, previews and cancellation under the
  // same CSP and resource tracking as PDF processing.
  const imageBytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 20;
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.locator('#pdf-files').setInputFiles({
    name: `${canary}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(imageBytes),
  });
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  await expect(
    page.getByAltText(`Converted preview: ${canary}-page-1.jpg`),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__privacyCheck.activeWorkers.size))
    .toBe(0);
  await expect
    .poll(() => page.evaluate(() => window.__privacyCheck.urls.size))
    .toBe(0);
  await expect(page.locator('.image-downloads img')).toHaveCount(0);

  const state = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: await indexedDB.databases(),
    caches: await caches.keys(),
    serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
    violations: window.__privacyCheck.violations,
  }));
  expect(state).toEqual({
    local: 0,
    session: 0,
    databases: [],
    caches: [],
    serviceWorkers: 0,
    violations: [],
  });
  expect(await context.cookies()).toEqual([]);
  expect(
    requests
      .filter(({ url }) => /^https?:/.test(url))
      .every(
        ({ url, method, body }) =>
          new URL(url).origin === 'http://127.0.0.1:4173' &&
          method === 'GET' &&
          !body,
      ),
  ).toBe(true);
  expect(JSON.stringify(requests)).not.toContain(canary);
  expect(consoleMessages.join('\n')).not.toContain(canary);
  expect(
    consoleMessages.filter((message) =>
      /content security policy|violates.*directive/i.test(message),
    ),
  ).toEqual([]);
});

test('production policy blocks external connections and allows PDF decoder WebAssembly', async ({
  page,
}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    let blocked = false;
    try {
      await fetch('https://example.invalid/privacy-policy-probe');
    } catch {
      blocked = true;
    }
    const wasm = await WebAssembly.compile(
      new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]),
    );
    return { blocked, wasm: wasm instanceof WebAssembly.Module };
  });
  expect(result).toEqual({ blocked: true, wasm: true });
});
