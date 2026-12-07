import { test, expect, takeDownload } from './fixtures.mjs';
import { degrees, PDFDocument, rgb } from 'pdf-lib';

async function fixture(encrypted = false, widths = [200, 300, 400]) {
  const document = await PDFDocument.create();
  for (const width of widths) {
    const page = document.addPage([width, 500]);
    page.drawRectangle({
      x: 20,
      y: 20,
      width: 100,
      height: 100,
      color: rgb(0.1, 0.5, 0.3),
    });
    page.drawText(`Page width ${width}`, { x: 20, y: 250, size: 12 });
  }
  document.getPage(document.getPageCount() - 1).setRotation(degrees(270));
  if (encrypted)
    document.context.trailerInfo.Encrypt = document.context.register(
      document.context.obj({}),
    );
  return {
    name: encrypted ? 'encrypted.pdf' : 'source.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await document.save()),
  };
}

async function uploadUnselected(page, files) {
  await page.locator('#pdf-files').setInputFiles(files);
  await expect(
    page.getByRole('button', { name: 'Deselect all', exact: true }),
  ).toBeEnabled();
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
}

async function readDownload(page, name) {
  if (name === 'extracted.pdf' || name.includes('(Edited)')) {
    const download = await takeDownload(page, name);
    const chunks = [];
    for await (const chunk of await download.createReadStream())
      chunks.push(chunk);
    return PDFDocument.load(Buffer.concat(chunks));
  }
  const pending = page.waitForEvent('download');
  await page
    .getByRole('link', {
      name: name === 'merged.pdf' ? 'Download merged PDF' : `Download ${name}`,
      exact: true,
    })
    .click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(name);
  const chunks = [];
  for await (const chunk of await download.createReadStream())
    chunks.push(chunk);
  return PDFDocument.load(Buffer.concat(chunks));
}

test('previews, keyboard selection, page actions, and local downloads', async ({
  page,
}) => {
  const errors = [];
  const external = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (
      /^https?:/.test(request.url()) &&
      new URL(request.url()).origin !== 'http://127.0.0.1:4173'
    )
      external.push(request.url());
  });
  await page.goto('/');
  await uploadUnselected(page, await fixture());
  await expect(
    page.getByRole('heading', { name: 'Selected documents (1)' }),
  ).toBeVisible();
  const first = page.getByRole('button', { name: 'Page 1', exact: true });
  await first.scrollIntoViewIfNeeded();
  await expect(page.locator('.page-grid canvas')).toHaveCount(3);
  await expect
    .poll(() =>
      page
        .locator('.page-grid canvas')
        .first()
        .evaluate((canvas) => {
          if (!canvas.width || !canvas.height) return false;
          const pixels = canvas
            .getContext('2d')
            .getImageData(0, 0, canvas.width, canvas.height).data;
          for (let index = 0; index < pixels.length; index += 4) {
            if (
              pixels[index + 3] &&
              pixels[index] < 100 &&
              pixels[index + 1] > 100 &&
              pixels[index + 2] < 120
            )
              return true;
          }
          return false;
        }),
    )
    .toBe(true);
  await first.focus();
  await page.keyboard.press('Space');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Page 3', exact: true }).click();
  await page
    .getByRole('button', { name: 'Download selected pages as PDF' })
    .click();
  const extracted = await readDownload(page, 'extracted.pdf');
  expect(extracted.getPages().map((item) => item.getWidth())).toEqual([
    200, 400,
  ]);

  await expect(
    page.getByRole('button', {
      name: 'Split selected pages as individual PDFs',
      exact: true,
    }),
  ).toBeVisible();
  const firstCard = page.locator('.page-card').first();
  await firstCard.hover();
  await firstCard
    .getByRole('button', { name: 'Rotate page 1 clockwise', exact: true })
    .click();
  await expect(
    page.getByRole('link', { name: 'Download extracted.pdf' }),
  ).toHaveCount(0);
  const thirdCard = page.locator('.page-card').nth(2);
  await thirdCard.hover();
  const editThird = thirdCard.getByRole('button', {
    name: 'Edit page 3',
    exact: true,
  });
  await editThird.click();
  const editor = page.getByRole('dialog', { name: 'Edit page 3' });
  await expect(editor).toBeVisible();
  await expect
    .poll(() => editor.locator('canvas').evaluate((canvas) => canvas.width))
    .toBeGreaterThan(280);
  await editor
    .getByRole('button', { name: 'Rotate clockwise', exact: true })
    .click();
  await page.keyboard.press('Escape');
  await expect(
    editor.getByRole('alertdialog', { name: 'Save your changes?' }),
  ).toBeVisible();
  await editor
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await expect(editThird).toBeFocused();
  await page.locator('.page-card').nth(1).hover();
  await page
    .getByRole('button', { name: 'Delete page 2', exact: true })
    .click();
  await expect(page.locator('.page-card')).toHaveCount(2);
  await expect(page.locator('.page-label')).toHaveText([
    '✓ Page 1',
    '✓ Page 3',
  ]);
  await expect(
    page.getByRole('button', { name: 'Page 1', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  const editedDownload = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download edited PDF', exact: true })
    .click();
  await editedDownload;
  const edited = await readDownload(page, 'source (Edited).pdf');
  expect(edited.getPages().map((item) => item.getWidth())).toEqual([200, 400]);
  expect(edited.getPages().map((item) => item.getRotation().angle)).toEqual([
    90, 0,
  ]);

  await page
    .getByRole('button', { name: 'Split selected pages as individual PDFs' })
    .click();
  expect((await readDownload(page, 'page-1.pdf')).getPageCount()).toBe(1);
  expect((await readDownload(page, 'page-3.pdf')).getPageCount()).toBe(1);
  const secondFile = await fixture();
  secondFile.name = 'second.pdf';
  await uploadUnselected(page, secondFile);
  await expect(
    page.getByRole('heading', { name: 'Selected documents (2)' }),
  ).toBeVisible();
  await expect(page.locator('#split-document')).toHaveValue('');
  await expect(page.locator('.page-card')).toHaveCount(5);
  const firstId = await page
    .locator('#split-document option')
    .nth(1)
    .getAttribute('value');
  const secondId = await page
    .locator('#split-document option')
    .nth(2)
    .getAttribute('value');
  await page.locator('#split-document').selectOption(secondId);
  await expect(page.locator(`[data-page-key="${secondId}:1"]`)).toBeVisible();
  await page.locator('#split-document').selectOption(firstId);
  await expect(page.locator(`[data-page-key="${firstId}:1"]`)).toHaveCount(0);
  await page.getByRole('button', { name: 'Merge PDFs', exact: true }).click();
  const merged = await readDownload(page, 'merged.pdf');
  expect(merged.getPages().map((item) => item.getWidth())).toEqual([
    200, 400, 200, 300, 400,
  ]);
  expect(merged.getPages().map((item) => item.getRotation().angle)).toEqual([
    90, 0, 0, 0, 270,
  ]);
  await page.locator('.page-card').last().hover();
  await page
    .locator('.page-card')
    .last()
    .getByTitle('Edit page', { exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Delete page', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.page-card').hover();
  await expect(page.locator('.page-card .danger')).toBeDisabled();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page.locator('.page-grid')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Download/ })).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('rejects encrypted and malformed files during selection and fits narrow screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await uploadUnselected(page, [
    await fixture(true),
    {
      name: 'broken.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\n%%EOF'),
    },
    await fixture(),
  ]);
  await expect(
    page.getByRole('heading', { name: 'Selected documents (1)' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(
    'Encrypted PDFs are not supported',
  );
  await expect(page.getByRole('alert')).toContainText('unreadable');
  await page
    .getByRole('button', { name: 'Page 1', exact: true })
    .scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('touch devices expose page tools and a responsive editor', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  try {
    await page.goto('http://127.0.0.1:4173');
    await uploadUnselected(page, await fixture());
    await expect(page.locator('.page-card')).toHaveCount(3);
    await expect(page.locator('.page-quick-actions').first()).toHaveCSS(
      'opacity',
      '0',
    );
    await page.getByRole('button', { name: 'Page 1', exact: true }).tap();
    await expect(page.locator('.page-quick-actions').first()).toHaveCSS(
      'opacity',
      '0',
    );
    await page.getByRole('button', { name: 'Page 1 tools', exact: true }).tap();
    await expect(page.locator('.page-quick-actions').first()).toHaveCSS(
      'opacity',
      '1',
    );
    await page.getByRole('button', { name: 'Edit page 1', exact: true }).tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect
      .poll(() => dialog.locator('canvas').evaluate((canvas) => canvas.width))
      .toBeGreaterThan(280);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await dialog.getByRole('button', { name: 'Close', exact: true }).tap();
    await expect(dialog).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('editor drafts support undo/redo, save, discard, and clean closing', async ({
  page,
}) => {
  await page.goto('/');
  await uploadUnselected(page, await fixture());
  await expect(page.locator('.page-card')).toHaveCount(3);
  const firstKey = await page
    .locator('.page-card')
    .first()
    .getAttribute('data-page-key');
  const first = page.locator(`[data-page-key="${firstKey}"] .page-select`);
  await first.click();
  await page.getByRole('heading', { name: 'Organize pages' }).hover();
  await expect(page.locator('.page-quick-actions').first()).toHaveCSS(
    'opacity',
    '0',
  );
  await expect(
    page.getByRole('button', { name: 'Edit page 1', exact: true }),
  ).toBeEnabled();
  await first.focus();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('button', { name: 'Edit page 1', exact: true }),
  ).toBeFocused();
  await expect(page.locator('.page-quick-actions').first()).toHaveCSS(
    'opacity',
    '1',
  );
  await page.keyboard.press('Enter');
  const editor = page.getByRole('dialog');
  const localHistory = editor.getByRole('group', { name: 'Editor history' });
  const globalHistory = page.getByRole('group', { name: 'Workspace history' });
  await expect(
    localHistory.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeDisabled();
  await editor
    .getByRole('button', { name: 'Rotate clockwise', exact: true })
    .click();
  await localHistory.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(
    localHistory.getByRole('button', { name: 'Redo', exact: true }),
  ).toBeEnabled();
  await localHistory.getByRole('button', { name: 'Redo', exact: true }).click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(
    editor.getByRole('alertdialog', { name: 'Save your changes?' }),
  ).toBeVisible();
  await editor
    .getByRole('button', { name: 'Keep editing', exact: true })
    .click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await editor
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Download edited PDF', exact: true }),
  ).toBeDisabled();
  await expect(
    globalHistory.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeDisabled();

  await page.locator('.page-card').first().hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  for (let turn = 0; turn < 4; turn += 1)
    await editor
      .getByRole('button', { name: 'Rotate clockwise', exact: true })
      .click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(editor).toHaveCount(0);

  await page.locator('.page-card').first().hover();
  const deleteQuick = page.getByRole('button', {
    name: 'Delete page 1',
    exact: true,
  });
  await expect(deleteQuick).toHaveCSS('color', 'rgb(255, 137, 156)');
  await expect(deleteQuick.locator('svg')).toHaveCount(1);
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  await editor
    .getByRole('button', { name: 'Delete page', exact: true })
    .click();
  await expect(
    editor.getByText('This page will be deleted', { exact: false }),
  ).toBeVisible();
  await localHistory.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(editor.locator('canvas')).toHaveCount(1);
  await localHistory.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.keyboard.press('Escape');
  await editor
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(first).toHaveCount(0);
  await globalHistory
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(first).toBeVisible();
  await globalHistory
    .getByRole('button', { name: 'Redo', exact: true })
    .click();
  await expect(first).toHaveCount(0);
  await globalHistory
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await page.locator('.page-card').first().hover();
  await page
    .getByRole('button', { name: 'Rotate page 1 clockwise', exact: true })
    .click();
  await expect(
    globalHistory.getByRole('button', { name: 'Redo', exact: true }),
  ).toBeDisabled();
});

test('keyboard and pointer reordering are undoable and included in downloads', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await uploadUnselected(page, await fixture());
  await expect(page.locator('.page-card')).toHaveCount(3);
  const order = () =>
    page
      .locator('.page-card')
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute('data-page-key')),
      );
  const originalOrder = await order();
  await page.getByRole('button', { name: 'Page 1', exact: true }).focus();
  const secondKey = await page
    .locator('.page-card')
    .nth(1)
    .getAttribute('data-page-key');
  await page.keyboard.press('Enter');
  await expect(page.locator('.page-card.dragging')).toHaveCount(1);
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /was moved over droppable area/ }),
  ).toHaveCount(1);
  // Let the keyboard sensor attach its deferred event listeners and measure cards.
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.keyboard.press('ArrowRight');
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: `was moved over droppable area ${secondKey}.` }),
  ).toBeVisible();
  await page.keyboard.press('Enter');
  await expect
    .poll(order)
    .toEqual([originalOrder[1], originalOrder[0], originalOrder[2]]);
  await expect(page.locator('.page-label')).toHaveText([
    'Page 2',
    'Page 1',
    'Page 3',
  ]);
  const history = page.getByRole('group', { name: 'Workspace history' });
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(order).toEqual(originalOrder);
  await history.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect
    .poll(order)
    .toEqual([originalOrder[1], originalOrder[0], originalOrder[2]]);

  const from = await page
    .getByRole('button', { name: 'Page 3', exact: true })
    .boundingBox();
  const to = await page.locator('.page-card').first().boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    from.x + from.width / 2 - 12,
    from.y + from.height / 2,
    { steps: 3 },
  );
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 15,
  });
  await page.mouse.up();
  await expect
    .poll(order)
    .toEqual([originalOrder[2], originalOrder[1], originalOrder[0]]);
  await expect(page.locator('.page-label')).toHaveText([
    'Page 3',
    'Page 2',
    'Page 1',
  ]);
  // dnd-kit suppresses clicks for 50ms after a pointer drop to avoid accidental selection.
  await page.waitForTimeout(60);
  const pending = page.waitForEvent('download');
  await page
    .getByRole('button', { name: 'Download edited PDF', exact: true })
    .click();
  await pending;
  const pdf = await readDownload(page, 'source (Edited).pdf');
  expect(pdf.getPages().map((item) => item.getWidth())).toEqual([
    400, 300, 200,
  ]);
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  expect(
    (await readDownload(page, 'extracted.pdf'))
      .getPages()
      .map((item) => item.getWidth()),
  ).toEqual([400, 300, 200]);
  expect(errors).toEqual([]);
});

test('all documents share one reorderable workspace and filtering preserves edits and combined export order', async ({
  page,
}) => {
  await page.goto('/');
  const secondFile = await fixture(false, [600, 700]);
  secondFile.name = 'second.pdf';
  await uploadUnselected(page, [await fixture(), secondFile]);
  await expect(page.locator('.page-card')).toHaveCount(5);
  await expect(page.locator('.page-label')).toHaveText([
    'Page 1',
    'Page 2',
    'Page 3',
    'Page 4',
    'Page 5',
  ]);
  await expect(page.locator('#split-document')).toHaveValue('');
  await expect(page.locator('.document-info .muted').first()).toContainText(
    /KB/,
  );
  await expect(page.locator('.drag-handle')).toHaveCount(0);
  const firstId = await page
    .locator('#split-document option')
    .nth(1)
    .getAttribute('value');
  const secondId = await page
    .locator('#split-document option')
    .nth(2)
    .getAttribute('value');
  const moving = page.locator(`[data-page-key="${secondId}:0"] .page-select`);
  await moving.scrollIntoViewIfNeeded();
  const from = await moving.boundingBox();
  const to = await page.locator('.page-card').first().boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    from.x + from.width / 2 - 12,
    from.y + from.height / 2,
    { steps: 3 },
  );
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 15,
  });
  await page.mouse.up();
  await expect(page.locator('.page-card').first()).toHaveAttribute(
    'data-page-key',
    `${secondId}:0`,
  );
  await expect(page.locator('.page-label')).toHaveText([
    'Page 4',
    'Page 1',
    'Page 2',
    'Page 3',
    'Page 5',
  ]);
  // dnd-kit suppresses accidental clicks briefly after a drop.
  await page.waitForTimeout(60);
  await page.locator('#split-document').selectOption(firstId);
  await expect(page.locator('.page-card')).toHaveCount(3);
  await expect(page.locator('.source-label')).toHaveText([
    'source.pdf',
    'source.pdf',
    'source.pdf',
  ]);
  await page.locator('#split-document').selectOption('');
  await expect(page.locator('.page-card')).toHaveCount(5);
  await expect(page.locator('.page-card').first()).toHaveAttribute(
    'data-page-key',
    `${secondId}:0`,
  );
  await page
    .getByRole('button', { name: 'Select all pages', exact: true })
    .click();
  await page
    .getByRole('button', {
      name: 'Download selected pages as PDF',
      exact: true,
    })
    .click();
  const expected = [600, 200, 300, 400, 700];
  expect(
    (await readDownload(page, 'extracted.pdf'))
      .getPages()
      .map((item) => item.getWidth()),
  ).toEqual(expected);
  await page.getByRole('button', { name: 'Merge PDFs', exact: true }).click();
  expect(
    (await readDownload(page, 'merged.pdf'))
      .getPages()
      .map((item) => item.getWidth()),
  ).toEqual(expected);
  const history = page.getByRole('group', { name: 'Workspace history' });
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.page-card').first()).toHaveAttribute(
    'data-page-key',
    `${firstId}:0`,
  );
  await history.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.page-card').first()).toHaveAttribute(
    'data-page-key',
    `${secondId}:0`,
  );
  await page
    .getByRole('button', { name: 'Remove second.pdf', exact: true })
    .click();
  await expect(page.locator('.page-card')).toHaveCount(3);
  await history.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.page-card')).toHaveCount(3);
  await expect(
    page.getByRole('heading', { name: 'Selected documents (1)' }),
  ).toBeVisible();
});

test('dragging beyond the last grid position does not enlarge scroll bounds', async ({
  page,
}) => {
  await page.goto('/');
  await uploadUnselected(
    page,
    await fixture(
      false,
      Array.from({ length: 18 }, (_, index) => 200 + index),
    ),
  );
  const grid = page.locator('.page-grid');
  await expect(page.locator('.page-card')).toHaveCount(18);
  const last = page.getByRole('button', { name: 'Page 18', exact: true });
  await last.scrollIntoViewIfNeeded();
  const before = await grid.evaluate((element) => ({
    width: element.scrollWidth,
    height: element.scrollHeight,
  }));
  const source = await last.boundingBox();
  await page.mouse.move(
    source.x + source.width / 2,
    source.y + source.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    source.x + source.width / 2 + 12,
    source.y + source.height / 2,
    { steps: 3 },
  );
  await expect(page.locator('.page-drag-overlay')).toBeVisible();
  await page.mouse.move(1279, 719, { steps: 15 });
  // Give auto-scroll multiple ticks to expose any growth feedback loop.
  for (let tick = 0; tick < 2; tick += 1) {
    await page.waitForTimeout(150);
    expect(
      await grid.evaluate((element) => ({
        width: element.scrollWidth,
        height: element.scrollHeight,
      })),
    ).toEqual(before);
  }
  const bounds = await grid.boundingBox();
  const overlay = await page.locator('.page-drag-overlay').boundingBox();
  expect(overlay.x + overlay.width).toBeLessThanOrEqual(
    bounds.x + bounds.width + 1,
  );
  expect(overlay.y + overlay.height).toBeLessThanOrEqual(
    bounds.y + bounds.height + 1,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.mouse.up();
  await expect(page.locator('.page-drag-overlay')).toHaveCount(0);
  await expect(last).toHaveAttribute('aria-pressed', 'false');
});

test('drag labels stay unchanged and the original placeholder remains fixed until drop or cancel', async ({
  page,
}) => {
  await page.goto('/');
  const secondFile = await fixture(false, [600]);
  secondFile.name = 'Second document.pdf';
  await uploadUnselected(page, [await fixture(), secondFile]);
  await expect(page.locator('.page-card')).toHaveCount(4);
  const source = page.locator('.page-card').first();
  await source.locator('.page-select').click();
  await source.scrollIntoViewIfNeeded();
  const originalCaption = await source.locator('.page-label').textContent();
  const originalName = await source.locator('.source-label').textContent();
  const positions = () =>
    page.locator('.page-card').evaluateAll((cards) =>
      cards.map((card) => {
        const rect = card.getBoundingClientRect();
        return {
          key: card.getAttribute('data-page-key'),
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        };
      }),
    );
  const originalPositions = await positions();
  const from = await source.locator('.page-select').boundingBox();
  const to = await page.locator('.page-card').nth(1).boundingBox();
  async function startMove() {
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      from.x + from.width / 2 + 12,
      from.y + from.height / 2,
      { steps: 3 },
    );
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
      steps: 10,
    });
  }
  await startMove();
  await expect(page.locator('.page-drag-overlay .page-label')).toHaveText(
    originalCaption,
  );
  await expect(page.locator('.page-drag-overlay .source-label')).toHaveText(
    originalName,
  );
  await expect(source.locator('.drag-placeholder-label')).toHaveText(
    'Original position',
  );
  await expect(source).toHaveCSS('border-top-style', 'dashed');
  await expect(page.locator('.page-card').nth(1)).toHaveClass(/drop-target/);
  expect(await positions()).toEqual(originalPositions);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.drag-placeholder-label')).toHaveCount(0);
  expect(await positions()).toEqual(originalPositions);
  await startMove();
  await expect(source.locator('.drag-placeholder-label')).toBeVisible();
  expect(await positions()).toEqual(originalPositions);
  await page.mouse.up();
  await expect(page.locator('.drag-placeholder-label')).toHaveCount(0);
  await expect(page.locator('.page-drag-overlay')).toHaveCount(0);
  await expect(page.locator('.page-card').nth(1)).toHaveAttribute(
    'data-page-key',
    originalPositions[0].key,
  );
});
