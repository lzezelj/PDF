import { test, expect, takeDownload } from './fixtures.mjs';
import { PDFDocument } from 'pdf-lib';

async function pdfFile(name = 'a.pdf', pages = 2, size) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i++)
    pdf
      .addPage([200, 300])
      .drawText(`Original ${name} page ${i + 1}`, { size: 10 });
  const bytes = Buffer.from(await pdf.save());
  const buffer = size ? Buffer.alloc(size, 0x20) : bytes;
  if (size) bytes.copy(buffer);
  return { name, mimeType: 'application/pdf', buffer };
}
async function edit(page, number) {
  const card = page.locator('.page-card').filter({
    has: page.getByRole('button', { name: `Page ${number}`, exact: true }),
  });
  await card.hover();
  await card
    .getByRole('button', { name: `Edit page ${number}`, exact: true })
    .click();
  const editor = page.getByRole('dialog', {
    name: `Edit page ${number}`,
    exact: true,
  });
  await expect(
    editor.getByRole('button', { name: 'Text', exact: true }),
  ).toBeEnabled();
  return editor;
}
async function addText(page, editor, text) {
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Enter');
  await editor
    .getByRole('textbox', { name: 'Text box 1', exact: true })
    .fill(text);
  await page.keyboard.press('Control+s');
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeDisabled();
}

test('Restore original inside editing resets only that page, confirms, and remains undoable', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await pdfFile());
  let editor = await edit(page, 2);
  await addText(page, editor, 'Keep second page');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  editor = await edit(page, 1);
  await addText(page, editor, 'Reset first page');
  await editor
    .getByRole('button', { name: 'Rotate clockwise', exact: true })
    .click();
  await editor
    .getByRole('button', { name: 'Rectangle selection', exact: true })
    .click();
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(
    editor.getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeEnabled();
  await editor
    .getByRole('button', { name: 'Restore original', exact: true })
    .click();
  let popup = page.getByRole('alertdialog', {
    name: 'Restore original page?',
    exact: true,
  });
  await expect(popup).toContainText('All changes to this page will be reset');
  await page.keyboard.press('Delete');
  await expect(page.getByRole('alertdialog')).toHaveCount(1);
  await expect(
    popup.getByRole('button', { name: 'Cancel', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(
    editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
  ).toHaveText('Reset first page');
  await editor
    .getByRole('button', { name: 'Restore original', exact: true })
    .click();
  await page.getByRole('button', { name: 'Restore page', exact: true }).click();
  await expect(editor.getByRole('textbox', { name: /^Text box / })).toHaveCount(
    0,
  );
  await editor.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(
    editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
  ).toHaveText('Reset first page');
  await editor.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor.getByRole('textbox', { name: /^Text box / })).toHaveCount(
    0,
  );
  await page.keyboard.press('Control+s');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  editor = await edit(page, 2);
  await expect(
    editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
  ).toHaveText('Keep second page');
});

test('document restore brings back deleted pages and clears only its edits, with Cancel and shared Undo', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .locator('#pdf-files')
    .setInputFiles([await pdfFile(), await pdfFile('b.pdf', 1)]);
  let editor = await edit(page, 1);
  await addText(page, editor, 'Restore me');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  editor = await edit(page, 3);
  await addText(page, editor, 'Keep other document');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.page-card').nth(1).hover();
  await page
    .getByRole('button', { name: 'Delete page 2', exact: true })
    .click();
  await expect(page.locator('.page-card')).toHaveCount(2);
  await page
    .getByRole('button', { name: 'Restore original a.pdf', exact: true })
    .click();
  const popup = page.getByRole('alertdialog', {
    name: 'Restore original document?',
    exact: true,
  });
  await expect(popup).toContainText(
    'Previously redacted information will become visible again',
  );
  await popup.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.page-card')).toHaveCount(2);
  await page
    .getByRole('button', { name: 'Restore original a.pdf', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Restore document', exact: true })
    .click();
  await expect(page.locator('.page-card')).toHaveCount(3);
  await expect(page.locator('.page-label')).toHaveText([
    /Page 1$/,
    /Page 2$/,
    /Page 3$/,
  ]);
  editor = await edit(page, 1);
  await expect(editor.getByRole('textbox', { name: /^Text box / })).toHaveCount(
    0,
  );
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  editor = await edit(page, 3);
  await expect(
    editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
  ).toHaveText('Keep other document');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByRole('group', { name: 'Workspace history', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(page.locator('.page-card')).toHaveCount(2);
  editor = await edit(page, 1);
  await expect(
    editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
  ).toHaveText('Restore me');
});

test('PDF size limits use decimal bytes, reject before inspection, and release quota on removal', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const NativeWorker = Worker;
    window.__inspectedSizes = [];
    window.Worker = class extends NativeWorker {
      constructor(url, ...args) {
        super(url, ...args);
        this.inspect = String(url).includes('inspect.worker');
      }
      postMessage(value, ...args) {
        if (this.inspect) window.__inspectedSizes.push(value.size);
        return super.postMessage(value, ...args);
      }
    };
  });
  await page.goto('/');
  await expect(page.getByText('PDF limits:', { exact: false })).toBeVisible();
  await page
    .locator('#pdf-files')
    .setInputFiles(await pdfFile('too-big.pdf', 1, 4_000_001));
  await expect(page.getByRole('alert')).toContainText('4 MB per-file limit');
  expect(await page.evaluate(() => window.__inspectedSizes)).toEqual([]);
  const files = [];
  for (let i = 0; i < 6; i++)
    files.push(await pdfFile(`four-${i}.pdf`, 1, 4_000_000));
  files.push(await pdfFile('one.pdf', 1, 1_000_000));
  files.push(await pdfFile('over-total.pdf', 1));
  await page.locator('#pdf-files').setInputFiles(files);
  await expect(page.locator('.document-list > li')).toHaveCount(7);
  await expect(page.getByRole('alert')).toContainText('25 MB total PDF limit');
  expect((await page.evaluate(() => window.__inspectedSizes)).length).toBe(7);
  await page
    .getByRole('button', { name: 'Remove four-0.pdf', exact: true })
    .click();
  await page
    .locator('#pdf-files')
    .setInputFiles(await pdfFile('replacement.pdf', 1, 4_000_000));
  await expect(page.locator('.document-list > li')).toHaveCount(7);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await page
    .locator('#pdf-files')
    .setInputFiles(await pdfFile('fresh.pdf', 1, 4_000_000));
  await expect(page.locator('.document-list > li')).toHaveCount(1);
});

test('shared processing guards block rapid duplicate and overlapping jobs and release on cancellation', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const NativeWorker = Worker;
    window.__heldJobs = [];
    window.__jobStarts = [];
    window.Worker = class extends NativeWorker {
      constructor(url, ...args) {
        super(url, ...args);
        this.url = String(url);
        this.dead = false;
      }
      postMessage(value, ...args) {
        if (
          this.url.includes('split.worker') ||
          (this.url.includes('image.worker') && value.action === 'encode')
        ) {
          window.__jobStarts.push(this.url);
          window.__heldJobs.push(() => {
            if (!this.dead)
              NativeWorker.prototype.postMessage.call(this, value, ...args);
          });
          return;
        }
        return super.postMessage(value, ...args);
      }
      terminate() {
        this.dead = true;
        return super.terminate();
      }
    };
  });
  await page.goto('/');
  await page
    .locator('#pdf-files')
    .setInputFiles([await pdfFile(), await pdfFile('b.pdf', 1)]);
  const pdf = page.getByRole('button', {
    name: 'Download selected pages as PDF',
    exact: true,
  });
  await expect(pdf).toBeEnabled();
  await pdf.evaluate((button) => {
    button.click();
    button.click();
  });
  await expect
    .poll(() => page.evaluate(() => window.__jobStarts.length))
    .toBe(1);
  await expect(page.locator('#pdf-files')).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Export images', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Merge PDFs', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Cancel', exact: true }),
  ).toHaveCount(0);
  await page.evaluate(() => window.__heldJobs.shift()());
  await expect(page.locator('#pdf-files')).toBeEnabled();
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => window.__jobStarts.length))
    .toBe(2);
  await expect(pdf).toBeDisabled();
  await page
    .getByRole('button', { name: 'Cancel image conversion', exact: true })
    .click();
  await expect(pdf).toBeEnabled();
  await pdf.click();
  await expect
    .poll(() => page.evaluate(() => window.__jobStarts.length))
    .toBe(3);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page.locator('#pdf-files')).toBeEnabled();
  await page.evaluate(() => {
    window.__heldJobs.forEach((run) => run());
  });
  await page
    .locator('#pdf-files')
    .setInputFiles(await pdfFile('after-cancel.pdf', 1));
  await expect(page.locator('.page-card')).toHaveCount(1);
});

test('page restoration removes its saved redaction and exports the original page content again', async ({
  page,
}) => {
  const { readFile } = await import('node:fs/promises');
  const { PDFName } = await import('pdf-lib');
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await pdfFile());
  const editor = await edit(page, 1);
  await editor
    .getByRole('button', { name: 'Rectangle selection', exact: true })
    .click();
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(
    editor.getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeEnabled();
  await page.keyboard.press('Delete');
  await page
    .getByRole('alertdialog', { name: 'Redact this area?', exact: true })
    .getByRole('button', { name: 'Redact area', exact: true })
    .click();
  await expect(
    editor.getByRole('button', { name: 'Rectangle selection', exact: true }),
  ).toBeEnabled();
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeEnabled();
  await page.keyboard.press('Control+s');
  await editor
    .getByRole('button', { name: 'Restore original', exact: true })
    .click();
  await page.getByRole('button', { name: 'Restore page', exact: true }).click();
  await page.keyboard.press('Control+s');
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeDisabled();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  const downloading = takeDownload(page, 'extracted.pdf');
  const pdf = await PDFDocument.load(
    await readFile(await (await downloading).path()),
  );
  expect(
    pdf.getPage(0).node.Resources().lookup(PDFName.of('Font')).asMap().size,
  ).toBeGreaterThan(0);
  expect(pdf.getPageCount()).toBe(2);
});
