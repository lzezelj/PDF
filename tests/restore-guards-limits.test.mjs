import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_PDF_BYTES,
  MAX_TOTAL_PDF_BYTES,
  pdfSizeIssue,
} from '../src/files/pdfLimits.ts';
import { createProcessingGuard } from '../src/shared/processingGuard.ts';
import { restoreDocument } from '../src/pdf/workspacePlan.ts';
import {
  createHistory,
  commitHistory,
  undoHistory,
  redoHistory,
} from '../src/shared/history.ts';

test('decimal PDF limits allow exact boundaries and reject excess before parsing', () => {
  assert.equal(MAX_PDF_BYTES, 4_000_000);
  assert.equal(MAX_TOTAL_PDF_BYTES, 25_000_000);
  assert.equal(pdfSizeIssue(4_000_000, 21_000_000), null);
  assert.match(pdfSizeIssue(4_000_001, 0), /4 MB/);
  assert.match(pdfSizeIssue(4_000_000, 21_000_001), /25 MB/);
  assert.equal(pdfSizeIssue(1_000_000, 24_000_000), null);
});

test('processing ownership blocks duplicate starts and stale releases cannot unlock a later job', () => {
  const guard = createProcessingGuard(),
    states = [];
  const unsubscribe = guard.subscribe(() => states.push(guard.isBusy()));
  const first = guard.tryStart();
  assert.equal(typeof first, 'function');
  assert.equal(guard.tryStart(), null);
  first();
  const second = guard.tryStart();
  assert.equal(typeof second, 'function');
  first();
  assert.equal(guard.isBusy(), true);
  assert.equal(guard.tryStart(), null);
  second();
  second();
  assert.equal(guard.isBusy(), false);
  assert.deepEqual(states, [true, false, true, false]);
  unsubscribe();
});

test('restoring a document clears all its edits and restores its own page slots without moving other documents', () => {
  const other = { deleted: [], rotations: { 0: 90 } };
  const plan = {
    order: [
      { documentId: 'a', index: 2 },
      { documentId: 'b', index: 0 },
      { documentId: 'a', index: 0 },
      { documentId: 'b', index: 1 },
      { documentId: 'a', index: 1 },
    ],
    edits: {
      a: {
        deleted: [0],
        rotations: { 1: 90 },
        texts: { 1: [{ id: 'text' }] },
        areas: { 1: [{ id: 'fill' }] },
        redactions: { 2: { id: 'base' } },
      },
      b: other,
    },
  };
  const restored = restoreDocument(plan, 'a');
  assert.equal(restored.edits.a, undefined);
  assert.equal(restored.edits.b, other);
  assert.deepEqual(restored.order, [
    { documentId: 'a', index: 0 },
    { documentId: 'b', index: 0 },
    { documentId: 'a', index: 1 },
    { documentId: 'b', index: 1 },
    { documentId: 'a', index: 2 },
  ]);
  const history = commitHistory(createHistory(plan), restored);
  assert.deepEqual(undoHistory(history).present, plan);
  assert.deepEqual(redoHistory(undoHistory(history)).present, restored);
  assert.deepEqual(plan.edits.a.deleted, [0]);
});
