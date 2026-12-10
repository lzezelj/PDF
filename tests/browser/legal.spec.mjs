import { test, expect } from './fixtures.mjs';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const operator = JSON.parse(
  readFileSync(new URL('../../config/operator.json', import.meta.url), 'utf8'),
);

for (const origin of ['http://127.0.0.1:4173', 'http://127.0.0.1:4174']) {
  test(`legal modals load English content and preserve workspace at ${origin}`, async ({
    page,
    context,
  }) => {
    await page.goto(origin);
    const pdf = await PDFDocument.create();
    pdf.addPage();
    await page.locator('#pdf-files').setInputFiles({
      name: 'local.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await pdf.save()),
    });
    await expect(
      page.getByRole('button', { name: 'Page 1', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    for (const [label, heading] of [
      ['Impressum', 'Impressum'],
      ['Privacy', 'Privacy policy'],
      ['Software licenses', 'Software licenses'],
    ]) {
      const link = page
        .getByRole('navigation', { name: 'Legal information' })
        .getByRole('link', { name: label, exact: true });
      await link.click();
      const modal = page.getByRole('dialog', { name: 'Legal information' });
      await expect(
        modal.getByRole('heading', { name: heading, exact: true }),
      ).toBeVisible();
      if (label === 'Impressum') {
        await expect(modal).toContainText(
          'imported JPG/PNG images at their original pixel resolution',
        );
      }
      if (label === 'Privacy') {
        await expect(modal).toContainText(
          'does not read clipboard contents in the background',
        );
        await expect(modal).toContainText('visual area selections');
        await expect(modal).toContainText('destination you explicitly select');
        await expect(modal).toContainText(
          'Target-size PDF compression runs locally',
        );
        await expect(modal).toContainText('Redaction affects exported copies');
        await expect(modal).toContainText('Undo history');
        await expect(modal).toContainText(
          'Restore original uses the source retained in memory',
        );
        await expect(modal).toContainText('25,000,000 bytes');
      }
      if (label === 'Software licenses') {
        await modal
          .getByText('Read full software notices', { exact: true })
          .click();
        await expect(modal.locator('pre')).toContainText('MIT License');
      } else
        await expect(modal.locator('address')).toContainText(operator.name);
      expect(context.pages()).toHaveLength(1);
      await page.keyboard.press('Escape');
      await expect(modal).not.toBeVisible();
      await expect(link).toBeFocused();
      await expect(
        page.getByRole('button', { name: 'Page 1', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
  });
}

test('legal content works with JavaScript disabled', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    const response = await page.goto('http://127.0.0.1:4173/privacy/');
    expect(response.status()).toBe(200);
    await expect(
      page.getByRole('heading', {
        name: 'Privacy policy',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Impressum', exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test('post-deployment HTTP verifier accepts the production preview and its worker assets', async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['scripts/verify-live.mjs', 'http://127.0.0.1:4173'],
    { cwd: new URL('../../', import.meta.url) },
  );
  expect(stdout).toContain('Live HTTP checks passed.');
});
