import { test, expect } from './fixtures.mjs';

test('large imported JPG selections and redaction keep native pixels without PDF upscaling', async ({
  page,
}) => {
  await page.goto('/');
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 2000;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  await page.locator('#pdf-files').setInputFiles({
    name: 'photo.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(data, 'base64'),
  });
  await page.locator('.page-card').hover();
  await page.getByRole('button', { name: 'Edit page 1', exact: true }).click();
  const editor = page.getByRole('dialog');
  await editor
    .getByRole('button', { name: 'Rectangle selection', exact: true })
    .click();
  const rect = await editor.locator('.text-stage').boundingBox();
  await page.mouse.move(rect.x + rect.width * 0.2, rect.y + rect.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * 0.4, rect.y + rect.height * 0.4, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(
    editor.getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeEnabled();
  await expect(editor.getByRole('alert')).toHaveCount(0);
  await editor.locator('.text-stage').focus();
  await page.keyboard.press('Delete');
  const prompt = page.getByRole('alertdialog', {
    name: 'Redact this area?',
    exact: true,
  });
  await expect(prompt).toContainText('original resolution');
  await prompt
    .getByRole('button', { name: 'Redact area', exact: true })
    .click();
  await expect(
    editor.getByRole('button', { name: 'Copy selection', exact: true }),
  ).toBeDisabled();
  await expect(editor.getByRole('alert')).toHaveCount(0);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await editor.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByRole('button', { name: 'Export images', exact: true })
    .click();
  const preview = page.locator('.image-downloads img');
  await expect(preview).toBeVisible();
  const result = await preview.evaluate(async (img) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return {
      width: canvas.width,
      height: canvas.height,
      inside: [...ctx.getImageData(900, 600, 1, 1).data],
      outside: [...ctx.getImageData(100, 100, 1, 1).data],
    };
  });
  expect(result.width).toBe(3000);
  expect(result.height).toBe(2000);
  expect(result.inside.slice(0, 3).every((value) => value >= 250)).toBe(true);
  expect(result.inside[3]).toBe(255);
  expect(result.outside[0]).toBeGreaterThan(240);
  expect(result.outside[1]).toBeLessThan(15);
});
