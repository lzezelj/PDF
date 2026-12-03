import assert from 'node:assert/strict';
import test from 'node:test';
import { resizeTextBox } from '../src/pdf/textBoxResize.ts';

test('all eight resize directions preserve the opposite edges at every quarter-turn rotation', () => {
  for (const rotation of [0, 90, 180, 270])
    for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      const box = {
        id: 'a',
        text: 'Text',
        size: 12,
        color: '#000000',
        x: 200,
        y: 300,
        width: 120,
        height: 80,
        rotation,
      };
      const next = resizeTextBox(box, 10, 15, handle, (overlay) => overlay);
      assert.equal(
        next.width,
        120 + (handle.includes('w') ? -10 : handle.includes('e') ? 10 : 0),
      );
      assert.equal(
        next.height,
        80 + (handle.includes('n') ? -15 : handle.includes('s') ? 15 : 0),
      );
      const angle = (rotation * Math.PI) / 180;
      const left =
        Math.cos(angle) * (next.x - box.x) + Math.sin(angle) * (next.y - box.y);
      const top =
        Math.sin(angle) * (next.x - box.x) - Math.cos(angle) * (next.y - box.y);
      assert(Math.abs(left - (handle.includes('w') ? 10 : 0)) < 1e-8);
      assert(Math.abs(top - (handle.includes('n') ? 15 : 0)) < 1e-8);
    }
});
test('minimum width and reflow height do not move the anchored opposite corner', () => {
  const box = {
    id: 'a',
    text: 'Text',
    size: 12,
    color: '#000000',
    x: 0,
    y: 100,
    width: 120,
    height: 80,
  };
  const next = resizeTextBox(box, 200, 70, 'nw', (overlay) => ({
    ...overlay,
    height: Math.max(overlay.height, 60),
  }));
  assert.equal(next.width, 24);
  assert.equal(next.height, 60);
  assert.equal(next.x + next.width, 120);
  assert.equal(next.y - next.height, 20);
});
