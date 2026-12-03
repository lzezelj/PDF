import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createHistory,
  commitHistory,
  undoHistory,
  redoHistory,
} from '../src/shared/history.ts';

test('undo and redo restore edits, and a new edit discards the redo branch', () => {
  const original = { deleted: [], rotations: {} };
  const deleted = { deleted: [1], rotations: {} };
  const rotated = { deleted: [1], rotations: { 0: 90 } };
  const first = commitHistory(createHistory(original), deleted);
  const second = commitHistory(first, rotated);
  const undone = undoHistory(second);
  assert.deepEqual(undone.present, deleted);
  assert.deepEqual(undoHistory(undone).present, original);
  assert.deepEqual(redoHistory(undone).present, rotated);
  const replacement = { deleted: [], rotations: { 2: 90 } };
  const branch = commitHistory(undone, replacement);
  assert.deepEqual(redoHistory(branch).present, replacement);
  assert.equal(branch.future.length, 0);
  assert.deepEqual(second.present, rotated);
});

test('no-op edits do not create history and history is bounded', () => {
  const initial = createHistory({ value: 0 });
  assert.equal(commitHistory(initial, { value: 0 }), initial);
  assert.equal(undoHistory(initial), initial);
  assert.equal(redoHistory(initial), initial);
  let history = initial;
  for (let value = 1; value <= 150; value += 1)
    history = commitHistory(history, { value });
  assert.equal(history.past.length, 100);
  assert.equal(history.present.value, 150);
  for (let index = 0; index < 100; index += 1) history = undoHistory(history);
  assert.equal(history.present.value, 50);
});
