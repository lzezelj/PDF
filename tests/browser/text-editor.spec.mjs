import { test, expect, takeDownload } from './fixtures.mjs';
import { PDFDocument, PDFName, degrees, decodePDFRawStream } from 'pdf-lib';

async function fixture(name = 'source.pdf') {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 300]).setRotation(degrees(90));
  return {
    name,
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  };
}
async function openEditor(page, number = 1) {
  const card = page.locator('.page-card').filter({
    has: page.getByRole('button', { name: `Page ${number}`, exact: true }),
  });
  await card.hover();
  const tools = page.getByRole('button', {
    name: `Page ${number} tools`,
    exact: true,
  });
  if (await tools.isVisible()) await tools.click();
  await page
    .getByRole('button', { name: `Edit page ${number}`, exact: true })
    .click();
  return page.getByRole('dialog');
}
async function save(editor) {
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await editor
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(editor).toHaveCount(0);
}
async function redPixels(locator) {
  return locator.evaluate(async (element) => {
    let canvas = element;
    if (element instanceof HTMLImageElement) {
      await element.decode();
      canvas = document.createElement('canvas');
      canvas.width = element.naturalWidth;
      canvas.height = element.naturalHeight;
      canvas.getContext('2d').drawImage(element, 0, 0);
    }
    if (!canvas.width || !canvas.height) return 0;
    const data = canvas
      .getContext('2d')
      .getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 0; i < data.length; i += 4)
      if (
        data[i] > 150 &&
        data[i + 1] < 100 &&
        data[i + 2] < 100 &&
        data[i + 3] > 100
      )
        count++;
    return count;
  });
}
test('uploads select all pages; manual deselection survives edits and filters; handling opens beside legal links', async ({
  page,
}) => {
  await page.goto('/');
  const navigation = page.getByRole('navigation', {
    name: 'Legal information',
  });
  await navigation
    .getByRole('button', { name: 'Privacy and document handling' })
    .click();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('heading', { name: 'Privacy and document handling' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  await expect(page.locator('.page-select')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Page 1', exact: true }).click();
  await page.locator('.page-card').hover();
  await page
    .getByRole('button', { name: 'Rotate page 1 clockwise', exact: true })
    .click();
  await expect(page.locator('.page-select')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.locator('#split-document').selectOption({ index: 1 });
  await expect(page.locator('.page-select')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.locator('#pdf-files').setInputFiles(await fixture('second.pdf'));
  await expect(
    page.getByRole('heading', { name: 'Selected documents (2)' }),
  ).toBeVisible();
  await page.locator('#split-document').selectOption('');
  await expect(page.locator('.page-select[aria-pressed="true"]')).toHaveCount(
    2,
  );
});
test('text drafts support click placement, movement, undo, save/discard and PDF/image exports', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  let editor = await openEditor(page);
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  const stage = editor.getByRole('group', { name: 'Page text boxes' });
  const bounds = await stage.boundingBox();
  await page.mouse.move(
    bounds.x + bounds.width * 0.15,
    bounds.y + bounds.height * 0.2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width * 0.65,
    bounds.y + bounds.height * 0.45,
    { steps: 8 },
  );
  await page.mouse.up();
  const area = editor.getByRole('textbox', { name: 'Text box 1', exact: true });
  await expect(area).toBeFocused();
  const history = editor.getByRole('group', { name: 'Editor history' });
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(area).toHaveCount(0);
  await history.getByRole('button', { name: 'Redo', exact: true }).click();
  await area.fill('Overlay\nsecond line');
  await editor.getByLabel('Font size', { exact: true }).fill('20');
  await editor.getByLabel('Text colour', { exact: true }).fill('#ff0000');
  const box = editor.locator('.text-box');
  const before = await box.boundingBox();
  const handle = await editor
    .locator('.text-box-border.border-top')
    .first()
    .boundingBox();
  await page.mouse.move(
    handle.x + handle.width / 4,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    handle.x + handle.width / 4 + 40,
    handle.y + handle.height / 2 + 20,
    { steps: 8 },
  );
  await page.mouse.up();
  await expect
    .poll(async () => Math.round((await box.boundingBox()).x - before.x))
    .toBe(40);
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect
    .poll(async () => Math.round((await box.boundingBox()).x - before.x))
    .toBe(0);
  await history.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect
    .poll(async () => Math.round((await box.boundingBox()).x - before.x))
    .toBe(40);
  const sizeBefore = await box.boundingBox();
  await editor
    .getByRole('slider', {
      name: 'Resize text box 1 bottom right',
      exact: true,
    })
    .scrollIntoViewIfNeeded();
  const corner = await editor
    .getByRole('slider', {
      name: 'Resize text box 1 bottom right',
      exact: true,
    })
    .boundingBox();
  await page.mouse.move(
    corner.x + corner.width / 2,
    corner.y + corner.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    corner.x + corner.width / 2 + 40,
    corner.y + corner.height / 2 + 20,
    { steps: 8 },
  );
  await page.mouse.up();
  expect((await box.boundingBox()).width).toBeGreaterThan(
    sizeBefore.width + 20,
  );
  await save(editor);
  await expect
    .poll(() => redPixels(page.locator('.page-grid canvas')))
    .toBeGreaterThan(10);
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  const download = await takeDownload(page, 'extracted.pdf');
  const chunks = [];
  for await (const chunk of await download.createReadStream())
    chunks.push(chunk);
  const pdf = await PDFDocument.load(Buffer.concat(chunks));
  const content = pdf
    .getPage(0)
    .node.Contents()
    .asArray()
    .map((ref) =>
      Buffer.from(
        decodePDFRawStream(pdf.context.lookup(ref)).decode(),
      ).toString(),
    )
    .join('');
  const embeddedFont = pdf.context.lookup(
    pdf
      .getPage(0)
      .node.Resources()
      .lookup(PDFName.of('Font'))
      .asMap()
      .values()
      .next().value,
  );
  expect(embeddedFont.toString()).toContain('LiberationSans');
  expect(content).toContain('20 Tf');
  expect(pdf.getPage(0).getRotation().angle).toBe(90);
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  const output = page.getByAltText('Converted preview: source-page-1.png');
  await expect(output).toBeVisible();
  expect(await redPixels(output)).toBeGreaterThan(10);
  const organizer = page.getByRole('group', { name: 'Workspace history' });
  await organizer.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => redPixels(page.locator('.page-grid canvas'))).toBe(0);
  await organizer.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect
    .poll(() => redPixels(page.locator('.page-grid canvas')))
    .toBeGreaterThan(10);
  editor = await openEditor(page);
  await editor
    .getByRole('textbox', { name: 'Text box 1', exact: true })
    .fill('Discard me');
  await page.keyboard.press('Escape');
  await editor
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  editor = await openEditor(page);
  await expect(
    editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
  ).toHaveText('Overlay\nsecond line');
  await editor
    .getByRole('textbox', { name: 'Text box 1', exact: true })
    .fill('\u{1f600}');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(
    editor.getByRole('button', { name: 'Save changes', exact: true }),
  ).toBeDisabled();
  await editor
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
});
test('image text overlays are present in native-resolution JPG conversion', async ({
  page,
}) => {
  await page.goto('/');
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 100, 80);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.locator('#pdf-files').setInputFiles({
    name: 'image.png',
    mimeType: 'image/png',
    buffer: Buffer.from(bytes),
  });
  const editor = await openEditor(page);
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.getByRole('group', { name: 'Page text boxes' }).focus();
  await page.keyboard.press('Enter');
  await editor
    .getByRole('textbox', { name: 'Text box 1', exact: true })
    .fill('Text');
  await editor.getByLabel('Font size', { exact: true }).fill('12');
  await editor.getByLabel('Text colour', { exact: true }).fill('#ff0000');
  await save(editor);
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  const preview = page.getByAltText('Converted preview: image-page-1.jpg');
  await expect(preview).toBeVisible();
  expect(await redPixels(preview)).toBeGreaterThan(5);
  expect(
    await preview.evaluate((img) => [img.naturalWidth, img.naturalHeight]),
  ).toEqual([100, 80]);
});

test('editor uses labelled icon tools and a contained responsive canvas without a centre-add button', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await openEditor(page);
  await expect(
    editor.getByRole('button', { name: 'Add text box at centre', exact: true }),
  ).toHaveCount(0);
  const restore = editor.getByRole('button', {
    name: 'Restore original',
    exact: true,
  });
  await expect(restore).toHaveText('Restore original');
  await expect(restore.locator('svg')).toHaveCount(0);
  const tools = editor
    .getByRole('button')
    .filter({ hasNotText: 'Restore original' });
  for (const button of await tools.all()) {
    await expect(button).toHaveAttribute('title', /.+/);
    await expect(button).toHaveAttribute('aria-label', /.+/);
    await expect(button.locator('svg')).toHaveCount(1);
    expect((await button.textContent()).trim()).toBe('');
  }
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.getByRole('group', { name: 'Page text boxes' }).focus();
  await page.keyboard.press('Enter');
  await expect(
    editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
  ).toBeFocused();
  await editor
    .getByRole('textbox', { name: 'Text box 1', exact: true })
    .fill('Keyboard box');
  await editor
    .getByRole('group', { name: 'Text box 1 controls', exact: true })
    .focus();
  await page.keyboard.press('ArrowRight');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      editor.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  const header = editor.locator('.editor-header');
  const before = await header.boundingBox();
  await editor.locator('.editor-canvas').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const after = await header.boundingBox();
  expect(after.y).toBe(before.y);
  await expect(
    editor.getByRole('button', { name: 'Close', exact: true }),
  ).toBeVisible();
});

test('the whole page fits without scrolling until zoomed, including after viewport changes', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await openEditor(page);
  const viewer = editor.locator('.editor-canvas');
  const fits = () =>
    viewer.evaluate((element) => {
      const page = element.querySelector('.text-stage').getBoundingClientRect(),
        bounds = element.getBoundingClientRect();
      return (
        page.left >= bounds.left - 1 &&
        page.top >= bounds.top - 1 &&
        page.right <= bounds.right + 1 &&
        page.bottom <= bounds.bottom + 1 &&
        element.scrollHeight <= element.clientHeight + 1 &&
        element.scrollWidth <= element.clientWidth + 1
      );
    });
  await expect.poll(fits).toBe(true);
  await expect(
    editor.getByRole('group', { name: 'Text', exact: true }),
  ).toBeVisible();
  await expect(
    editor.getByRole('group', { name: 'Zoom', exact: true }),
  ).toBeVisible();
  await editor.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await editor.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect
    .poll(() =>
      viewer.evaluate(
        (element) =>
          element.scrollHeight > element.clientHeight ||
          element.scrollWidth > element.clientWidth,
      ),
    )
    .toBe(true);
  await editor.getByRole('button', { name: 'Fit page', exact: true }).click();
  await expect.poll(fits).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(fits).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => getComputedStyle(document.body).fontFamily),
  ).toContain('Toolkit Liberation Sans');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(editor).toHaveCount(0);
});

test('text boxes use eight resize handles and Delete/Backspace preserve normal text editing', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await openEditor(page);
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.getByRole('group', { name: 'Page text boxes' }).focus();
  await page.keyboard.press('Enter');
  const area = editor.getByRole('textbox', { name: 'Text box 1', exact: true });
  await area.fill('AB');
  await page.keyboard.press('Backspace');
  await expect(area).toHaveText('A');
  await area.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
  await page.keyboard.press('Delete');
  await expect(area).toHaveText('');
  await area.fill('Keep editable');
  await expect(editor.locator('.text-box-handle')).toHaveCount(8);
  await expect(
    editor.getByRole('slider', { name: 'Rotate text box 1', exact: true }),
  ).toHaveCount(1);
  await expect(
    editor.getByRole('button', { name: 'Delete text box', exact: true }),
  ).toHaveCount(0);
  await expect(editor.locator('.text-box-move,.text-box-resize')).toHaveCount(
    0,
  );
  const border = editor.getByRole('group', {
    name: 'Text box 1 controls',
    exact: true,
  });
  await border.focus();
  await page.keyboard.press('Delete');
  await expect(area).toHaveCount(0);
  const history = editor.getByRole('group', { name: 'Editor history' });
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(area).toHaveText('Keep editable');
  await border.focus();
  await page.keyboard.press('Backspace');
  await expect(area).toHaveCount(0);
});

test('full-screen compact groups provide 16 colour swatches and Custom opens the native picker', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await openEditor(page);
  const rect = await editor.boundingBox(),
    size = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }));
  expect(rect).toMatchObject({
    x: 0,
    y: 0,
    width: size.width,
    height: size.height,
  });
  await expect(editor.locator('.editor-hint')).toHaveCount(0);
  await expect(
    editor.getByText('Liberation Sans', { exact: true }),
  ).toHaveCount(0);
  expect(
    (await editor.getByLabel('Font size', { exact: true }).boundingBox()).width,
  ).toBeLessThanOrEqual(56);
  const groups = editor.locator('.editor-control-group');
  const styles = await groups.evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element);
      return [style.padding, style.borderRadius, style.borderColor];
    }),
  );
  expect(styles[0]).toEqual(styles[1]);
  await editor
    .getByRole('button', { name: 'Choose text colour', exact: true })
    .click();
  const palette = page.getByRole('dialog', {
    name: 'Text colours',
    exact: true,
  });
  await expect(palette.locator('.colour-swatches button')).toHaveCount(16);
  await palette.getByRole('button', { name: 'Red', exact: true }).click();
  await expect(editor.getByLabel('Text colour', { exact: true })).toHaveValue(
    '#ff0000',
  );
  const input = editor.getByLabel('Text colour', { exact: true });
  await input.evaluate((element) => {
    element.dataset.pickerClicks = '0';
    element.addEventListener('click', (event) => {
      event.preventDefault();
      element.dataset.pickerClicks = String(
        Number(element.dataset.pickerClicks) + 1,
      );
    });
  });
  await editor
    .getByRole('button', { name: 'Choose text colour', exact: true })
    .click();
  await palette
    .getByRole('button', { name: 'Custom colour...', exact: true })
    .click();
  await expect(input).toHaveAttribute('data-picker-clicks', '1');
  await input.fill('#123456');
  await expect(input).toHaveValue('#123456');
});

test('drag rotation snaps to 45 degrees around the box centre and persists through history and PDF export', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  let editor = await openEditor(page);
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.getByRole('group', { name: 'Page text boxes' }).focus();
  await page.keyboard.press('Enter');
  const area = editor.getByRole('textbox', { name: 'Text box 1', exact: true });
  await area.fill('Rotatable');
  const box = editor.locator('.text-box'),
    before = await box.boundingBox(),
    handle = await editor
      .getByRole('slider', { name: 'Rotate text box 1', exact: true })
      .boundingBox();
  const centre = {
      x: before.x + before.width / 2,
      y: before.y + before.height / 2,
    },
    start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  const radius = Math.hypot(start.x - centre.x, start.y - centre.y),
    angle =
      Math.atan2(start.y - centre.y, start.x - centre.x) + (43 * Math.PI) / 180;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(
    centre.x + Math.cos(angle) * radius,
    centre.y + Math.sin(angle) * radius,
    { steps: 10 },
  );
  await page.mouse.up();
  await expect(editor.getByLabel('Text rotation', { exact: true })).toHaveValue(
    '45',
  );
  const after = await box.boundingBox();
  expect(Math.abs(after.x + after.width / 2 - centre.x)).toBeLessThan(1);
  expect(Math.abs(after.y + after.height / 2 - centre.y)).toBeLessThan(1);
  const history = editor.getByRole('group', { name: 'Editor history' });
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.getByLabel('Text rotation', { exact: true })).toHaveValue(
    '0',
  );
  await history.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor.getByLabel('Text rotation', { exact: true })).toHaveValue(
    '45',
  );
  await save(editor);
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  const pending = takeDownload(page, 'extracted.pdf');
  const download = await pending;
  const chunks = [];
  for await (const chunk of await download.createReadStream())
    chunks.push(chunk);
  const pdf = await PDFDocument.load(Buffer.concat(chunks));
  const contents = pdf
    .getPage(0)
    .node.Contents()
    .asArray()
    .map((ref) =>
      Buffer.from(
        decodePDFRawStream(pdf.context.lookup(ref)).decode(),
      ).toString(),
    )
    .join('');
  expect(contents).toContain('0.707106');
  editor = await openEditor(page);
  await editor
    .getByRole('textbox', { name: 'Text box 1', exact: true })
    .focus();
  await expect(editor.getByLabel('Text rotation', { exact: true })).toHaveValue(
    '45',
  );
});

test('wheel and keyboard zoom preserve the page focus without editing text', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await openEditor(page);
  await expect(
    editor.getByRole('button', { name: 'Text', exact: true }),
  ).toBeEnabled();
  await editor.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('+');
  await expect(editor.getByLabel('Zoom level', { exact: true })).toHaveText(
    '125%',
  );
  await page.keyboard.press('0');
  await expect(editor.getByLabel('Zoom level', { exact: true })).toHaveText(
    '100%',
  );
  const stage = editor.locator('.text-stage');
  const before = await stage.boundingBox(),
    anchor = {
      x: before.x + before.width / 2,
      y: before.y + before.height * 0.35,
    };
  await page.mouse.move(anchor.x, anchor.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect
    .poll(async () =>
      parseInt(
        await editor.getByLabel('Zoom level', { exact: true }).textContent(),
      ),
    )
    .toBeGreaterThan(100);
  const after = await stage.boundingBox();
  expect(Math.abs(after.y + after.height * 0.35 - anchor.y)).toBeLessThan(2);
  await editor.getByRole('button', { name: 'Fit page', exact: true }).click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(editor).toHaveCount(0);
});

test('two-finger pinch zooms the document without creating edits', async ({
  browser,
}) => {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1000, height: 800 },
  });
  const page = await context.newPage();
  try {
    await page.goto('http://127.0.0.1:4173/');
    await page.locator('#pdf-files').setInputFiles(await fixture());
    const editor = await openEditor(page);
    await expect(
      editor.getByRole('button', { name: 'Text', exact: true }),
    ).toBeEnabled();
    const rect = await editor.locator('.text-stage').boundingBox(),
      x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    const session = await context.newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: x - 40, y, id: 1 },
        { x: x + 40, y, id: 2 },
      ],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: x - 80, y, id: 1 },
        { x: x + 80, y, id: 2 },
      ],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await expect(editor.getByLabel('Zoom level', { exact: true })).toHaveText(
      '200%',
    );
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(editor).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('Ctrl left drag pans a zoomed page without changing text drafts', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await openEditor(page);
  await expect(
    editor.getByRole('button', { name: 'Text', exact: true }),
  ).toBeEnabled();
  for (let i = 0; i < 8; i++)
    await editor.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  const viewer = editor.locator('.editor-canvas');
  const rect = await viewer.boundingBox();
  const before = await viewer.evaluate((e) => ({
    x: e.scrollLeft,
    y: e.scrollTop,
  }));
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.down();
  await page.mouse.move(
    rect.x + rect.width / 2 - 60,
    rect.y + rect.height / 2 - 50,
    { steps: 5 },
  );
  await page.mouse.up();
  await page.keyboard.up('Control');
  const after = await viewer.evaluate((e) => ({
    x: e.scrollLeft,
    y: e.scrollTop,
  }));
  expect(after.x - before.x).toBeCloseTo(60, 0);
  expect(after.y - before.y).toBeCloseTo(50, 0);
  await expect(editor.locator('.text-box')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(editor).toHaveCount(0);
});

test('history shortcuts preserve native undo and redo inside text boxes', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  const editor = await openEditor(page);
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Enter');
  const text = editor.getByRole('textbox', { name: 'Text box 1', exact: true });
  await text.fill('Keep box');
  await text.press('End');
  await text.pressSequentially('!');
  await expect(text).toHaveText('Keep box!');
  await text.press('Control+z');
  await expect(text).toHaveText('Keep box');
  await text.press('Control+y');
  await expect(text).toHaveText('Keep box!');
  await expect(text).toHaveCount(1);
});

test('save popup is compact with text buttons; Save and Ctrl S commit without closing the editor', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles(await fixture());
  let editor = await openEditor(page);
  await editor
    .getByRole('button', { name: 'Rotate clockwise', exact: true })
    .click();
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeDisabled();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(editor).toHaveCount(0);
  editor = await openEditor(page);
  await editor.getByRole('button', { name: 'Text', exact: true }).click();
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Enter');
  const text = editor.getByRole('textbox', { name: 'Text box 1', exact: true });
  await text.fill('Saved using Ctrl S');
  await text.press('Control+s');
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeDisabled();
  await expect(editor).toBeVisible();
  await text.fill('Unsaved edit');
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  const prompt = page.getByRole('alertdialog', {
    name: 'Save your changes?',
    exact: true,
  });
  await expect(prompt).toBeVisible();
  expect((await prompt.boundingBox()).width).toBeLessThan(520);
  for (const label of ['Save changes', 'Discard changes', 'Keep editing']) {
    const button = prompt.getByRole('button', { name: label, exact: true });
    await expect(button).toHaveText(label);
    await expect(button.locator('svg')).toHaveCount(0);
  }
  await expect(
    prompt.getByRole('button', { name: 'Keep editing', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(prompt).toHaveCount(0);
  await expect(editor).toBeVisible();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  editor = await openEditor(page);
  await expect(
    editor.getByRole('textbox', { name: 'Text box 1', exact: true }),
  ).toHaveText('Saved using Ctrl S');
});
