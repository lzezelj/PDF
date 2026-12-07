import { test, expect } from '@playwright/test';
import { PDFDocument, PDFName, rgb } from 'pdf-lib';
import { readFile } from 'node:fs/promises';

async function open(page, secret) {
  const pdf = await PDFDocument.create();
  const p = pdf.addPage([300, 200]);
  p.drawRectangle({
    x: 30,
    y: 100,
    width: 60,
    height: 60,
    color: rgb(1, 0, 0),
  });
  p.drawRectangle({
    x: 200,
    y: 20,
    width: 50,
    height: 50,
    color: rgb(0, 0, 1),
  });
  if (secret)
    p.drawText(secret, { x: 32, y: 120, size: 3, color: rgb(0, 0, 0) });
  await page.goto('/');
  await page.locator('#pdf-files').setInputFiles({
    name: 'areas.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await page.locator('.page-card').hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  const editor = page.getByRole('dialog');
  await expect(
    editor.getByRole('button', { name: 'Text', exact: true }),
  ).toBeEnabled();
  return editor;
}
async function draw(page, editor, freehand = false) {
  await editor
    .getByRole('button', {
      name: freehand ? 'Freehand selection' : 'Rectangle selection',
      exact: true,
    })
    .click();
  const rect = await editor.locator('.text-stage').boundingBox();
  const at = (x, y) => ({
    x: rect.x + (x * rect.width) / 300,
    y: rect.y + (y * rect.height) / 200,
  });
  let p = at(30, 40);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  if (freehand) {
    for (const [x, y] of [
      [90, 40],
      [60, 100],
      [30, 40],
    ]) {
      p = at(x, y);
      await page.mouse.move(p.x, p.y, { steps: 10 });
    }
  } else {
    p = at(90, 100);
    await page.mouse.move(p.x, p.y, { steps: 10 });
  }
  await page.mouse.up();
  await expect(
    editor.getByRole('button', { name: 'Move selected area', exact: true }),
  ).toHaveCount(1);
  await expect(
    editor.getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeEnabled();
  return at;
}
async function confirmRedaction(page) {
  const prompt = page.getByRole('alertdialog', {
    name: 'Redact this area?',
    exact: true,
  });
  await expect(prompt).toBeVisible();
  await prompt
    .getByRole('button', { name: 'Redact area', exact: true })
    .click();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Rectangle selection', exact: true }),
  ).toBeEnabled();
}
async function exportPixels(
  page,
  format = 'PNG',
  coordinates = {
    original: [60, 70],
    target: [160, 70],
    corner: [85, 95],
    blue: [225, 155],
  },
) {
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await page.locator('#image-format').selectOption(format.toLowerCase());
  await page
    .getByRole('button', { name: `Generate ${format} images`, exact: true })
    .click();
  const link = page.getByRole('link', { name: /Download areas-page-1/ });
  await expect(link).toBeVisible();
  const download = page.waitForEvent('download');
  await link.click();
  const bytes = await readFile(await (await download).path());
  return page.evaluate(
    async ({ data, coordinates }) => {
      const blob = new Blob([
        Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
      ]);
      const image = await createImageBitmap(blob),
        canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      image.close();
      const pixel = (x, y) =>
        Array.from(
          ctx.getImageData(
            Math.floor((x * 150) / 72),
            Math.floor((y * 150) / 72),
            1,
            1,
          ).data,
        );
      const result = Object.fromEntries(
        Object.entries(coordinates).map(([name, [x, y]]) => [
          name,
          pixel(x, y),
        ]),
      );
      canvas.width = 0;
      canvas.height = 0;
      return result;
    },
    { data: bytes.toString('base64'), coordinates },
  );
}

test('rectangle selection moves by its border, covers its source, supports undo and exports visual pixels', async ({
  page,
}) => {
  const editor = await open(page),
    at = await draw(page, editor);
  const stage = await editor.locator('.text-stage').boundingBox();
  const start = {
      x: stage.x + stage.width * 0.1,
      y: stage.y + stage.height * 0.35,
    },
    end = {
      x: stage.x + stage.width * (130 / 300),
      y: stage.y + stage.height * 0.35,
    };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await expect(editor.locator('.area-piece')).toHaveCount(1);
  await editor.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.locator('.area-piece')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(editor.locator('.area-piece')).toHaveCount(1);
  const pixels = await exportPixels(page);
  await expect(
    page.getByRole('button', { name: 'Download edited PDF', exact: true }),
  ).toBeEnabled();
  await page
    .getByRole('button', { name: 'Download edited PDF', exact: true })
    .click();
  const pdfDownload = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download areas (Edited).pdf' }).click();
  const result = await PDFDocument.load(
    await readFile(await (await pdfDownload).path()),
  );
  expect(
    result.getPage(0).node.Resources().lookup(PDFName.of('XObject')).asMap()
      .size,
  ).toBe(1);
  expect(pixels.original.slice(0, 3).every((v) => v >= 254)).toBe(true);
  expect(pixels.target[0]).toBeGreaterThanOrEqual(253);
  expect(pixels.target[1]).toBeLessThanOrEqual(2);
  expect(pixels.blue[2]).toBeGreaterThanOrEqual(253);
});

test('freehand deletion covers only the drawn polygon and Backspace does not navigate away', async ({
  page,
}) => {
  const editor = await open(page);
  await draw(page, editor, true);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Backspace');
  await confirmRedaction(page);
  await expect(
    editor.getByRole('button', { name: 'Move selected area', exact: true }),
  ).toHaveCount(0);
  const pixels = await exportPixels(page);
  expect(pixels.original.slice(0, 3).every((v) => v >= 254)).toBe(true);
  expect(pixels.corner[0]).toBeGreaterThanOrEqual(254);
  expect(pixels.corner[1]).toBeLessThanOrEqual(1);
});

test('internal copy paste follows the pointer, falls back to visible centre, and discard does not commit it', async ({
  page,
}) => {
  const editor = await open(page),
    at = await draw(page, editor);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Control+c');
  let p = at(160, 70);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.press('Control+v');
  await expect(editor.locator('.area-piece')).toHaveCount(1);
  let rect = await editor
    .getByRole('button', { name: 'Move selected area', exact: true })
    .boundingBox();
  expect(Math.abs(rect.x + rect.width / 2 - p.x)).toBeLessThan(2);
  expect(Math.abs(rect.y + rect.height / 2 - p.y)).toBeLessThan(2);
  await page.mouse.move(1, 1);
  await page.keyboard.press('Control+v');
  await expect(editor.locator('.area-piece')).toHaveCount(2);
  rect = await editor
    .getByRole('button', { name: 'Move selected area', exact: true })
    .boundingBox();
  p = at(150, 100);
  expect(Math.abs(rect.x + rect.width / 2 - p.x)).toBeLessThan(2);
  expect(Math.abs(rect.y + rect.height / 2 - p.y)).toBeLessThan(2);
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await editor
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  await page.locator('.page-card').hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  await expect(page.getByRole('dialog').locator('.area-piece')).toHaveCount(0);
  await page.getByRole('dialog').locator('.text-stage').focus();
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('dialog').locator('.area-piece')).toHaveCount(1);
});

test('colour sampler uses the visible page and chosen clear colour is included in exports', async ({
  page,
}) => {
  const editor = await open(page);
  await editor
    .getByRole('button', {
      name: 'Sample selection colour from page',
      exact: true,
    })
    .click();
  const rect = await editor.locator('.text-stage').boundingBox();
  await page.mouse.click(
    rect.x + (rect.width * 225) / 300,
    rect.y + (rect.height * 155) / 200,
  );
  await expect
    .poll(async () => {
      const hex = await editor
        .getByLabel('Selection colour', { exact: true })
        .inputValue();
      return (
        parseInt(hex.slice(5, 7), 16) >= 253 &&
        parseInt(hex.slice(3, 5), 16) <= 2
      );
    })
    .toBe(true);
  await draw(page, editor);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Delete');
  await confirmRedaction(page);
  const pixels = await exportPixels(page);
  expect(pixels.original[2]).toBeGreaterThanOrEqual(253);
  expect(pixels.original[0]).toBeLessThanOrEqual(2);
});

test('keyboard selection, copy and paste stay local; Clear all releases URLs and the internal clipboard', async ({
  page,
  context,
}) => {
  const requests = [];
  context.on('request', (request) =>
    requests.push({
      url: request.url(),
      method: request.method(),
      body: request.postData(),
    }),
  );
  await page.addInitScript(() => {
    const urls = new Set(),
      violations = [];
    let clipboardCalls = 0;
    const create = URL.createObjectURL.bind(URL),
      revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      urls.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      urls.delete(url);
      revoke(url);
    };
    for (const name of ['read', 'write', 'readText', 'writeText'])
      Object.defineProperty(navigator.clipboard, name, {
        value: () => {
          clipboardCalls++;
          throw new Error('System clipboard must not be used.');
        },
      });
    document.addEventListener('securitypolicyviolation', (e) =>
      violations.push(e.violatedDirective),
    );
    window.__selectionPrivacy = {
      urls,
      violations,
      get clipboardCalls() {
        return clipboardCalls;
      },
    };
  });
  const editor = await open(page);
  await editor
    .getByRole('button', { name: 'Rectangle selection', exact: true })
    .click();
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Enter');
  await expect(
    editor.getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeEnabled();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(editor.locator('.area-piece')).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => window.__selectionPrivacy.urls.size))
    .toBeGreaterThan(0);
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await editor
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__selectionPrivacy.urls.size))
    .toBe(0);
  const next = await open(page);
  await expect(
    next.getByRole('button', { name: 'Paste selection', exact: true }),
  ).toBeDisabled();
  const privacy = await page.evaluate(() => ({
    calls: window.__selectionPrivacy.clipboardCalls,
    violations: window.__selectionPrivacy.violations,
    local: localStorage.length,
    session: sessionStorage.length,
  }));
  expect(privacy).toEqual({ calls: 0, violations: [], local: 0, session: 0 });
  expect(
    requests.every(
      (r) =>
        new URL(r.url).origin === 'http://127.0.0.1:4173' &&
        r.method === 'GET' &&
        !r.body,
    ),
  ).toBe(true);
});

test('image uploads retain visual covers in the native-resolution image worker export', async ({
  page,
}) => {
  await page.goto('/');
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 300, 200);
    ctx.fillStyle = 'red';
    ctx.fillRect(30, 40, 60, 60);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#pdf-files').setInputFiles({
    name: 'image.png',
    mimeType: 'image/png',
    buffer: Buffer.from(data, 'base64'),
  });
  await page.locator('.page-card').hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  const editor = page.getByRole('dialog');
  await expect(
    editor.getByRole('button', { name: 'Text', exact: true }),
  ).toBeEnabled();
  await draw(page, editor);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Delete');
  await confirmRedaction(page);
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await editor
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await page.locator('#image-format').selectOption('jpg');
  await page
    .getByRole('button', { name: 'Generate JPG images', exact: true })
    .click();
  const link = page.getByRole('link', {
    name: 'Download image-page-1.jpg',
    exact: true,
  });
  await expect(link).toBeVisible();
  const downloading = page.waitForEvent('download');
  await link.click();
  const bytes = await readFile(await (await downloading).path());
  const pixels = await page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]),
      ),
      canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return {
      width: canvas.width,
      height: canvas.height,
      pixel: Array.from(ctx.getImageData(60, 70, 1, 1).data),
    };
  }, bytes.toString('base64'));
  expect(pixels.width).toBe(300);
  expect(pixels.height).toBe(200);
  expect(pixels.pixel.slice(0, 3).every((v) => v >= 253)).toBe(true);
});

test('Ctrl Z and Ctrl Y undo editor drafts and saved workspace edits without undoing twice', async ({
  page,
}) => {
  const editor = await open(page);
  await draw(page, editor, true);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Delete');
  await confirmRedaction(page);
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeEnabled();
  await page.keyboard.press('Control+z');
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeDisabled();
  await page.keyboard.press('Control+y');
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeEnabled();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await editor
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  const history = page.getByRole('group', {
    name: 'Workspace history',
    exact: true,
  });
  await history.getByRole('button', { name: 'Undo', exact: true }).focus();
  await page.keyboard.press('Control+z');
  await expect(
    page.getByRole('button', { name: 'Download edited PDF', exact: true }),
  ).toBeDisabled();
  await page.keyboard.press('Control+y');
  await expect(
    page.getByRole('button', { name: 'Download edited PDF', exact: true }),
  ).toBeEnabled();
  await page.locator('.page-card').hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  await expect(
    page.getByRole('dialog').locator('.text-stage > canvas'),
  ).toHaveCount(1);
});

test('freehand selection dims the outside and leaves the selected interior clear until cancelled', async ({
  page,
}) => {
  const editor = await open(page);
  await draw(page, editor, true);
  const shade = editor.locator('.selection-outside-shade');
  await expect(shade).toHaveCount(1);
  await expect(shade).toHaveCSS('pointer-events', 'none');
  const alpha = await editor.locator('.area-layer').evaluate(async (svg) => {
    const clone = svg.cloneNode(true);
    clone
      .querySelectorAll('.area-border, .area-outline')
      .forEach((e) => e.remove());
    clone.setAttribute('width', '300');
    clone.setAttribute('height', '200');
    // Inline the shade style so this isolated SVG renders the same mask without page CSS.
    clone
      .querySelector('.selection-outside-shade')
      .setAttribute('fill', '#172a30');
    clone
      .querySelector('.selection-outside-shade')
      .setAttribute('fill-opacity', '0.28');
    const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(clone)], {
        type: 'image/svg+xml',
      }),
    );
    const image = new Image();
    try {
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 300;
      canvas.height = 200;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return {
        inside: ctx.getImageData(60, 70, 1, 1).data[3],
        outside: ctx.getImageData(85, 95, 1, 1).data[3],
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  });
  expect(alpha.inside).toBe(0);
  expect(alpha.outside).toBeGreaterThan(50);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Escape');
  await expect(shade).toHaveCount(0);
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(editor).toHaveCount(0);
});

test('moving a pasted piece reveals the content underneath without a clearing cover', async ({
  page,
}) => {
  const editor = await open(page);
  await draw(page, editor);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Control+c');
  let rect = await editor.locator('.text-stage').boundingBox();
  await page.mouse.move(
    rect.x + (rect.width * 225) / 300,
    rect.y + (rect.height * 155) / 200,
  );
  await page.keyboard.press('Control+v');
  await expect(editor.locator('.area-piece')).toHaveCount(1);
  rect = await editor.locator('.text-stage').boundingBox();
  const start = {
    x: rect.x + (rect.width * 195) / 300,
    y: rect.y + (rect.height * 140) / 200,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x - rect.width / 3, start.y, { steps: 10 });
  await expect(editor.locator('.area-layer > g > polygon')).toHaveCount(0);
  await page.mouse.up();
  await expect(editor.locator('.area-layer > g > polygon')).toHaveCount(0);
  const pixels = await exportPixels(page);
  expect(pixels.blue[2]).toBeGreaterThanOrEqual(253);
  expect(pixels.blue[0]).toBeLessThanOrEqual(2);
  expect(pixels.original[0]).toBeGreaterThanOrEqual(253);
});

test('deleting a pasted piece removes only that piece and leaves no document edit', async ({
  page,
}) => {
  const editor = await open(page);
  await draw(page, editor);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Control+c');
  const rect = await editor.locator('.text-stage').boundingBox();
  await page.mouse.move(
    rect.x + (rect.width * 225) / 300,
    rect.y + (rect.height * 155) / 200,
  );
  await page.keyboard.press('Control+v');
  await expect(editor.locator('.area-piece')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(editor.locator('.area-piece')).toHaveCount(0);
  await expect(editor.locator('.area-layer > g > polygon')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(editor).toHaveCount(0);
});

test('redacted PDFs contain only rebuilt pixels, remain redacted on reopen and support undo after saving', async ({
  page,
}) => {
  const secret = 'PRIVATE_REDACTION_78429';
  let editor = await open(page, secret);
  await draw(page, editor);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Delete');
  await confirmRedaction(page);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(
    editor.getByRole('button', { name: 'Save', exact: true }),
  ).toBeDisabled();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByRole('button', { name: 'Download edited PDF', exact: true })
    .click();
  const downloading = page.waitForEvent('download');
  await page
    .getByRole('link', { name: 'Download areas (Edited).pdf', exact: true })
    .click();
  const bytes = await readFile(await (await downloading).path());
  const pdf = await PDFDocument.load(bytes),
    resources = pdf.getPage(0).node.Resources();
  expect(resources.lookup(PDFName.of('XObject')).asMap().size).toBe(1);
  expect(resources.lookup(PDFName.of('Font')).asMap().size).toBe(0);
  await page.locator('.page-card').hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  editor = page.getByRole('dialog');
  // Copying after reopening must see the redacted base, not recover original pixels.
  await draw(page, editor);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Control+c');
  const rect = await editor.locator('.text-stage').boundingBox();
  await page.mouse.move(
    rect.x + (rect.width * 160) / 300,
    rect.y + (rect.height * 70) / 200,
  );
  await page.keyboard.press('Control+v');
  const pixels = await exportPixels(page);
  expect(pixels.target.slice(0, 3).every((v) => v >= 253)).toBe(true);
  // A redacted page can be restored in the workspace with Undo, but exported copies contain only rebuilt pixels.
  await page
    .getByRole('group', { name: 'Workspace history', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await page
    .getByRole('group', { name: 'Workspace history', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Download edited PDF', exact: true }),
  ).toBeDisabled();
});

for (const freehand of [false, true])
  test(`${freehand ? 'freehand' : 'rectangle'} fill uses the shared palette and exports the selected shape`, async ({
    page,
  }) => {
    const editor = await open(page);
    await draw(page, editor, freehand);
    await editor
      .getByRole('button', { name: 'Choose selection colour', exact: true })
      .click();
    const palette = editor.getByRole('dialog', {
      name: 'Selection colour palette',
      exact: true,
    });
    await expect(palette.locator('.colour-swatches button')).toHaveCount(16);
    await expect(
      palette.getByRole('button', { name: 'Custom colour...', exact: true }),
    ).toBeVisible();
    await palette.getByRole('button', { name: 'Blue', exact: true }).click();
    await editor
      .getByRole('button', { name: 'Fill selection', exact: true })
      .click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(editor.locator('.area-layer > g > polygon')).toHaveCount(1);
    await editor.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(editor.locator('.area-layer > g > polygon')).toHaveCount(0);
    await editor.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(editor.locator('.area-layer > g > polygon')).toHaveCount(1);
    const pixels = await exportPixels(page);
    expect(pixels.original[2]).toBeGreaterThanOrEqual(253);
    expect(pixels.original[0]).toBeLessThanOrEqual(2);
    if (freehand) expect(pixels.corner[0]).toBeGreaterThanOrEqual(253);
  });

test('redaction follows page rotation and a second deletion uses the rebuilt page', async ({
  page,
}) => {
  const editor = await open(page);
  await editor
    .getByRole('button', { name: 'Rotate clockwise', exact: true })
    .click();
  const drawRotated = async (left, top, right, bottom) => {
    await editor
      .getByRole('button', { name: 'Rectangle selection', exact: true })
      .click();
    const rect = await editor.locator('.text-stage').boundingBox();
    await page.mouse.move(
      rect.x + (rect.width * left) / 200,
      rect.y + (rect.height * top) / 300,
    );
    await page.mouse.down();
    await page.mouse.move(
      rect.x + (rect.width * right) / 200,
      rect.y + (rect.height * bottom) / 300,
      { steps: 10 },
    );
    await page.mouse.up();
    await expect(
      editor.getByRole('button', { name: 'Copy selection', exact: true }),
    ).toBeEnabled();
  };
  await drawRotated(100, 30, 160, 90);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Delete');
  await confirmRedaction(page);
  await drawRotated(20, 200, 70, 250);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(
    editor.getByRole('button', { name: 'Rectangle selection', exact: true }),
  ).toBeEnabled();
  await expect(
    editor.getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeDisabled();
  const pixels = await exportPixels(page, 'PNG', {
    red: [130, 60],
    blue: [45, 225],
  });
  expect(pixels.red.slice(0, 3).every((v) => v >= 253)).toBe(true);
  expect(pixels.blue.slice(0, 3).every((v) => v >= 253)).toBe(true);
});

test('redaction replaces partially selected boundary pixels completely', async ({
  page,
}) => {
  const editor = await open(page);
  await editor
    .getByRole('button', { name: 'Rectangle selection', exact: true })
    .click();
  const rect = await editor.locator('.text-stage').boundingBox();
  await page.mouse.move(
    rect.x + (rect.width * 30.3) / 300,
    rect.y + (rect.height * 40.3) / 200,
  );
  await page.mouse.down();
  await page.mouse.move(
    rect.x + (rect.width * 90.3) / 300,
    rect.y + (rect.height * 100.3) / 200,
    { steps: 10 },
  );
  await page.mouse.up();
  await expect(
    editor.getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeEnabled();
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Delete');
  await confirmRedaction(page);
  const pixels = await exportPixels(page, 'PNG', {
    boundary: [30.3, 70],
    interior: [60, 70],
  });
  expect(pixels.boundary.slice(0, 3).every((v) => v >= 253)).toBe(true);
  expect(pixels.interior.slice(0, 3).every((v) => v >= 253)).toBe(true);
});
