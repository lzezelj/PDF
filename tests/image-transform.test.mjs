import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resizeArea,
  orientArea,
  areaCentre,
  validArea,
} from '../src/pdf/areaOverlays.ts';
const base = {
  id: 'a',
  x: 10,
  y: 20,
  width: 100,
  height: 50,
  rotation: 0,
  color: '#ffffff',
  points: [
    { x: 10, y: 20 },
    { x: 110, y: 20 },
    { x: 110, y: 70 },
    { x: 10, y: 70 },
  ],
  image: new Blob([], { type: 'image/png' }),
};
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
test('all image resize handles keep the opposite corner or edge fixed at arbitrary rotations', () => {
  for (const angle of [0, 45, 90, 135, 270, 312])
    for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      const source = orientArea(base, angle);
      const next = resizeArea(source, 17, -9, handle);
      assert.equal(next.image, source.image);
      assert.ok(validArea(next));
      const before = areaCentre(source),
        after = areaCentre(next);
      const radians = (angle * Math.PI) / 180;
      const dx =
          (after.x - before.x) * Math.cos(radians) +
          (after.y - before.y) * Math.sin(radians),
        dy =
          -(after.x - before.x) * Math.sin(radians) +
          (after.y - before.y) * Math.cos(radians);
      close(
        dx,
        handle.includes('w')
          ? (source.width - next.width) / 2
          : handle.includes('e')
            ? (next.width - source.width) / 2
            : 0,
      );
      close(
        dy,
        handle.includes('s')
          ? (source.height - next.height) / 2
          : handle.includes('n')
            ? (next.height - source.height) / 2
            : 0,
      );
    }
});
test('Ctrl resizing preserves the current aspect ratio for all handles, including minimum sizes', () => {
  for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'])
    for (const delta of [50, -1000]) {
      const result = resizeArea(base, delta, delta / 3, handle, true);
      close(result.width / result.height, 2);
      assert.ok(result.width >= 8 && result.height >= 8);
      assert.equal(result.image, base.image);
    }
  assert.notEqual(
    resizeArea(base, 50, 5, 'ne').width / resizeArea(base, 50, 5, 'ne').height,
    2,
  );
});
test('image rotation preserves its centre and rotates freehand geometry without copying pixel bytes', () => {
  const rotated = orientArea(base, 37);
  close(areaCentre(base).x, areaCentre(rotated).x);
  close(areaCentre(base).y, areaCentre(rotated).y);
  assert.equal(rotated.image, base.image);
  assert.ok(validArea(rotated));
  assert.equal(validArea({ ...rotated, rotation: 360 }), false);
});
