import assert from 'node:assert/strict';
import test from 'node:test';
import {
  rotateTextBox,
  snapTextAngle,
  textBoxCentre,
} from '../src/pdf/textBoxRotation.ts';
import { validTextOverlay } from '../src/pdf/textOverlays.ts';

test('rotating padded boxes preserves their centre for every 45-degree stop and arbitrary angles', () => {
  const box = {
    id: 'a',
    text: 'Text',
    size: 24,
    color: '#000000',
    x: 10,
    y: 100,
    width: 160,
    height: 80,
    padding: 4,
    rotation: 90,
  };
  const centre = textBoxCentre(box);
  for (const angle of [0, 45, 90, 135, 180, 225, 270, 315, 359.9, 22.5]) {
    const rotated = rotateTextBox(box, angle),
      actual = textBoxCentre(rotated);
    assert(Math.abs(actual.x - centre.x) < 1e-8);
    assert(Math.abs(actual.y - centre.y) < 1e-8);
    assert(validTextOverlay(rotated));
  }
});
test('rotation snaps near 45-degree stops, crosses zero and allows free angles outside the snap tolerance', () => {
  for (const stop of [0, 45, 90, 135, 180, 225, 270, 315]) {
    assert.equal(snapTextAngle(stop + 4), stop);
    assert.equal(snapTextAngle(stop - 4), stop);
  }
  assert.equal(snapTextAngle(22.5), 22.5);
  assert.equal(snapTextAngle(359), 0);
  assert.equal(snapTextAngle(-1), 0);
});
