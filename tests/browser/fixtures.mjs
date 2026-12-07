import { test as base, expect } from '@playwright/test';
const downloads = new WeakMap();
export async function takeDownload(page, name) {
  const list = downloads.get(page);
  const index = list.findIndex((item) => item.suggestedFilename() === name);
  if (index >= 0) return list.splice(index, 1)[0];
  const result = await page.waitForEvent('download', {
    predicate: (item) => item.suggestedFilename() === name,
  });
  const position = list.indexOf(result);
  if (position >= 0) list.splice(position, 1);
  return result;
}
export const test = base.extend({
  nativeSave: [false, { option: true }],
  page: async ({ page, nativeSave }, use) => {
    if (!nativeSave)
      await page.addInitScript(() =>
        Object.defineProperty(window, 'showSaveFilePicker', {
          configurable: true,
          writable: true,
          value: undefined,
        }),
      );
    const list = [];
    downloads.set(page, list);
    page.on('download', (item) => list.push(item));
    await use(page);
    downloads.delete(page);
  },
});
export { expect };
