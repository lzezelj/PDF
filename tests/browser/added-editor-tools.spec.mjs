import { test, expect } from '@playwright/test';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
async function fixture() {
  const pdf = await PDFDocument.create();
  pdf.addPage([210, 297]).drawText('Original one');
  pdf.addPage([210, 297]).drawText('Original two');
  return {
    name: 'original.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  };
}
async function open(page) {
  await page.locator('.page-card').first().hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  const editor = page.getByRole('dialog', { name: /Edit page/ });
  await expect(
    editor.getByRole('button', { name: 'Text', exact: true }),
  ).toBeEnabled();
  return editor;
}
async function edited(page) {
  await page
    .getByRole('button', { name: 'Download edited PDF', exact: true })
    .click();
  const pending = page.waitForEvent('download');
  await page
    .getByRole('link', { name: 'Download original (Edited).pdf', exact: true })
    .click();
  return PDFDocument.load(await readFile(await (await pending).path()));
}
async function image(page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 80;
    canvas.height = 40;
    const c = canvas.getContext('2d');
    c.fillStyle = '#ff0000';
    c.fillRect(0, 0, 80, 40);
    return canvas.toDataURL();
  });
}

test('plus tile appends portrait pages, export in order, and support Undo and document restore', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await expect(page.locator('.page-grid > button').last()).toHaveAccessibleName(
    'Add blank page',
  );
  await page
    .getByRole('button', { name: 'Add blank page', exact: true })
    .click();
  await expect(page.locator('.page-label')).toHaveText([
    /Page 1$/,
    /Page 2$/,
    /Page 3$/,
  ]);
  const pdf = await edited(page);
  expect(pdf.getPageCount()).toBe(3);
  expect(pdf.getPage(2).getWidth()).toBeLessThan(pdf.getPage(2).getHeight());
  const history = page.getByRole('group', {
    name: 'Workspace history',
    exact: true,
  });
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.page-label')).toHaveText([/Page 1$/, /Page 2$/]);
  await history.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.page-card')).toHaveCount(3);
  await page
    .getByRole('button', { name: 'Restore original original.pdf', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Restore document', exact: true })
    .click();
  await expect(page.locator('.page-label')).toHaveText([/Page 1$/, /Page 2$/]);
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.page-label')).toHaveText([
    /Page 1$/,
    /Page 2$/,
    /Page 3$/,
  ]);
  await page
    .locator('#pdf-files')
    .setInputFiles({ ...(await fixture()), name: 'another.pdf' });
  await expect(page.locator('.page-label')).toHaveText([
    /Page 1$/,
    /Page 2$/,
    /Page 3$/,
    /Page 4$/,
    /Page 5$/,
  ]);
});

test('whole text boxes retain real bold italic fonts and underline in saved PDF exports', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await open(page);
  await editor.getByRole('button', { name: 'Bold', exact: true }).click();
  await editor.getByRole('button', { name: 'Italic', exact: true }).click();
  await editor.getByRole('button', { name: 'Underline', exact: true }).click();
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  const stage = editor.getByRole('group', { name: 'Page text boxes' });
  await stage.focus();
  await page.keyboard.press('Enter');
  const text = editor.getByRole('textbox', { name: 'Text box 1', exact: true });
  await text.fill('Styled text');
  await expect(text).toHaveCSS('font-weight', '700');
  await expect(text).toHaveCSS('font-style', 'italic');
  await expect(text).toHaveCSS('text-decoration-line', 'underline');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  const pdf = await edited(page);
  const fonts = pdf.getPage(0).node.Resources().lookup(PDFName.of('Font'));
  expect(
    fonts
      .values()
      .some((ref) =>
        String(pdf.context.lookup(ref).get(PDFName.of('BaseFont'))).includes(
          'LiberationSans-BoldItalic',
        ),
      ),
  ).toBe(true);
  const contents = pdf.getPage(0).node.Contents();
  const operators = Array.from({ length: contents.size() }, (_, i) =>
    Buffer.from(
      decodePDFRawStream(pdf.context.lookup(contents.get(i))).decode(),
    ).toString(),
  ).join('');
  expect(operators).toContain(' l');
});

test('file images and explicit screenshot paste create editable overlays with Undo and PDF export', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await open(page);
  const data = await image(page);
  await editor.getByLabel('Image to add', { exact: true }).setInputFiles({
    name: 'picture.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data.split(',')[1], 'base64'),
  });
  await expect(editor.locator('.area-layer image')).toHaveCount(1);
  await editor.getByRole('group', { name: 'Page text boxes' }).focus();
  await page.evaluate(async (data) => {
    const blob = new Blob(
      [
        Uint8Array.from(atob(data.split(',')[1]), (character) =>
          character.charCodeAt(0),
        ),
      ],
      { type: 'image/png' },
    );
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([blob], 'screenshot.png', { type: 'image/png' }),
    );
    document.activeElement.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    );
  }, data);
  await expect(editor.locator('.area-layer image')).toHaveCount(2);
  const history = editor.getByRole('group', { name: 'Editor history' });
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.locator('.area-layer image')).toHaveCount(1);
  await history.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor.locator('.area-layer image')).toHaveCount(2);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  const pdf = await edited(page);
  expect(
    pdf.getPage(0).node.Resources().lookup(PDFName.of('XObject')).keys().length,
  ).toBe(2);
});

test('selected characters receive formatting separately and border selection formats the whole box', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await open(page);
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  const stage = editor.getByRole('group', { name: 'Page text boxes' });
  await stage.focus();
  await page.keyboard.press('Enter');
  const text = editor.getByRole('textbox', { name: 'Text box 1', exact: true });
  await text.fill('hello world');
  await text.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode();
    const range = document.createRange();
    range.setStart(node, 6);
    range.setEnd(node, 11);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    element.dispatchEvent(new Event('select', { bubbles: true }));
  });
  await expect
    .poll(() => page.evaluate(() => window.getSelection().toString()))
    .toBe('world');
  await editor.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(text.locator('span').filter({ hasText: 'world' })).toHaveCSS(
    'font-weight',
    '700',
  );
  await expect(text.locator('span').filter({ hasText: 'hello' })).toHaveCSS(
    'font-weight',
    '400',
  );
  await editor.getByRole('button', { name: 'Italic', exact: true }).click();
  await editor.getByRole('button', { name: 'Underline', exact: true }).click();
  await editor.getByLabel('Font size', { exact: true }).fill('30');
  await editor.getByLabel('Text colour', { exact: true }).fill('#ff0000');
  await expect(text.locator('span').filter({ hasText: 'world' })).toHaveCSS(
    'font-style',
    'italic',
  );
  await expect(text.locator('span').filter({ hasText: 'world' })).toHaveCSS(
    'font-size',
    '30px',
  );
  await expect(text.locator('span').filter({ hasText: 'world' })).toHaveCSS(
    'color',
    'rgb(255, 0, 0)',
  );
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  const pdf = await edited(page);
  const resources = pdf.getPage(0).node.Resources().lookup(PDFName.of('Font'));
  expect(
    resources
      .values()
      .some((ref) =>
        String(pdf.context.lookup(ref).get(PDFName.of('BaseFont'))).includes(
          'LiberationSans-BoldItalic',
        ),
      ),
  ).toBe(true);
  const again = await open(page);
  await expect(
    again.locator('.rich-text-input span').filter({ hasText: 'world' }),
  ).toHaveCSS('font-weight', '700');
  await again.locator('.text-box').focus();
  await again.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(
    again.locator('.rich-text-input span').filter({ hasText: 'hello' }),
  ).toHaveCSS('font-weight', '700');
});

test('native multiline text selection formats the correct line and underline can be removed from a range', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await open(page);
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.getByRole('group', { name: 'Page text boxes' }).focus();
  await page.keyboard.press('Enter');
  const text = editor.getByRole('textbox', { name: 'Text box 1', exact: true });
  await text.pressSequentially('first');
  await page.keyboard.press('Enter');
  await text.pressSequentially('second');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await expect
    .poll(() => page.evaluate(() => window.getSelection().toString()))
    .toBe('second');
  await editor.getByRole('button', { name: 'Underline', exact: true }).click();
  await expect(text.locator('span').filter({ hasText: 'second' })).toHaveCSS(
    'text-decoration-line',
    'underline',
  );
  await expect(text.locator('span').filter({ hasText: 'first' })).toHaveCSS(
    'text-decoration-line',
    'none',
  );
  await editor.locator('.text-box').focus();
  await editor.getByRole('button', { name: 'Underline', exact: true }).click();
  await expect(text).toHaveCSS('text-decoration-line', 'underline');
  await text.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  await editor.getByRole('button', { name: 'Underline', exact: true }).click();
  await expect(text).toHaveCSS('text-decoration-line', 'none');
});

test('pictures resize freely or with Ctrl aspect lock, rotate, undo and export without clearing underlying content', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await open(page),
    data = await image(page);
  await editor.getByLabel('Image to add', { exact: true }).setInputFiles({
    name: 'picture.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data.split(',')[1], 'base64'),
  });
  const picture = editor.locator('.area-piece image');
  await expect(picture).toHaveCount(1);
  const dims = () =>
    picture.evaluate((element) => ({
      width: Number(element.getAttribute('width')),
      height: Number(element.getAttribute('height')),
    }));
  const first = await dims();
  await expect(editor.locator('.image-resize-handle')).toHaveCount(8);
  const right = editor.getByRole('slider', {
    name: 'Resize image right',
    exact: true,
  });
  const bounds = await right.boundingBox();
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 2 + 40,
    bounds.y + bounds.height / 2,
    { steps: 5 },
  );
  await page.mouse.up();
  const stretched = await dims();
  expect(stretched.width).toBeGreaterThan(first.width);
  expect(stretched.height).toBeCloseTo(first.height, 5);
  const history = editor.getByRole('group', { name: 'Editor history' });
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(dims).toEqual(first);
  await editor.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const corner = editor.getByRole('slider', {
      name: 'Resize image bottom right',
      exact: true,
    }),
    b = await corner.boundingBox();
  await page.keyboard.down('Control');
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 45, b.y + b.height / 2 + 10, {
    steps: 5,
  });
  await page.mouse.up();
  await page.keyboard.up('Control');
  const locked = await dims();
  expect(locked.width).toBeGreaterThan(first.width);
  expect(locked.width / locked.height).toBeCloseTo(
    first.width / first.height,
    5,
  );
  const outline = await editor
    .getByRole('button', { name: 'Move selected area', exact: true })
    .boundingBox();
  const rotationHandle = await editor
    .getByRole('slider', { name: 'Rotate image', exact: true })
    .boundingBox();
  const cx = outline.x + outline.width / 2,
    cy = outline.y + outline.height / 2,
    rx = rotationHandle.x + rotationHandle.width / 2,
    ry = rotationHandle.y + rotationHandle.height / 2;
  await page.mouse.move(rx, ry);
  await page.mouse.down();
  await page.mouse.move(
    cx + (rx - cx - (ry - cy)) / Math.sqrt(2),
    cy + (rx - cx + (ry - cy)) / Math.sqrt(2),
    { steps: 8 },
  );
  await page.mouse.up();

  await expect(
    editor.getByRole('slider', { name: 'Rotate image', exact: true }),
  ).toHaveAttribute('aria-valuenow', '45');
  await editor.getByLabel('Image rotation', { exact: true }).fill('37');
  await editor
    .getByRole('slider', { name: 'Resize image top left', exact: true })
    .focus();
  await page.keyboard.press('Control+ArrowLeft');
  expect((await dims()).width / (await dims()).height).toBeCloseTo(2, 5);
  await expect(
    editor.locator('.area-layer > g').first().locator('polygon'),
  ).toHaveCount(0);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  const pdf = await edited(page);
  expect(
    pdf.getPage(0).node.Resources().lookup(PDFName.of('Font')).keys().length,
  ).toBeGreaterThan(0);
  expect(
    pdf.getPage(0).node.Resources().lookup(PDFName.of('XObject')).keys().length,
  ).toBe(1);
  const reopened = await open(page);
  await reopened.locator('.area-piece').click();
  await expect(
    reopened.getByLabel('Image rotation', { exact: true }),
  ).toHaveValue('37');
  await reopened
    .getByRole('button', { name: 'Copy selection', exact: true })
    .click();
  await reopened
    .getByRole('button', { name: 'Paste selection', exact: true })
    .click();
  await expect(
    reopened.getByLabel('Image rotation', { exact: true }),
  ).toHaveValue('37');
  await expect(reopened.locator('.area-piece image')).toHaveCount(2);
});
