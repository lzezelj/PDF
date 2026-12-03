import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { processWorkspace } from '../src/pdf/processWorkspace.ts';
import {
  emptyWorkspace,
  reconcileWorkspace,
  reconcileWorkspaceHistory,
  reorderVisiblePages,
  visiblePages,
} from '../src/pdf/workspacePlan.ts';
import {
  createHistory,
  commitHistory,
  undoHistory,
} from '../src/shared/history.ts';
import { formatFileSize } from '../src/shared/formatFileSize.ts';

async function fixture(id, widths) {
  const document = await PDFDocument.create();
  widths.forEach((width) => document.addPage([width, 500]));
  return {
    id,
    file: new File([await document.save()], `${id}.pdf`),
    pages: widths.length,
  };
}

test('combined extraction, merging, and split outputs follow cross-document order', async () => {
  const documents = [
    await fixture('a', [200, 300]),
    await fixture('b', [400, 450]),
  ];
  const plan = reconcileWorkspace(emptyWorkspace, documents);
  plan.order = [plan.order[2], plan.order[0], plan.order[3], plan.order[1]];
  plan.edits.a = { deleted: [], rotations: { 0: 90 } };
  for (const action of ['extract', 'merge', 'edited', 'pages']) {
    const outputs = await processWorkspace({
      documents,
      plan,
      action,
      selected: plan.order,
    });
    const pages = (
      await Promise.all(
        outputs.map(async ({ bytes }) =>
          (await PDFDocument.load(bytes)).getPages(),
        ),
      )
    ).flat();
    assert.deepEqual(
      pages.map((page) => page.getWidth()),
      [400, 200, 450, 300],
    );
    assert.deepEqual(
      pages.map((page) => page.getRotation().angle),
      [0, 90, 0, 0],
    );
    if (action === 'pages')
      assert.equal(new Set(outputs.map(({ name }) => name)).size, 4);
  }
  const [filtered] = await processWorkspace({
    documents,
    plan,
    action: 'edited',
    selected: [],
    documentId: 'a',
  });
  assert.deepEqual(
    (await PDFDocument.load(filtered.bytes))
      .getPages()
      .map((page) => page.getWidth()),
    [200, 300],
  );
});

test('filter reordering preserves positions belonging to other documents and deleted pages', async () => {
  const documents = [
    await fixture('a', [200, 300, 350]),
    await fixture('b', [400]),
  ];
  const plan = reconcileWorkspace(emptyWorkspace, documents);
  plan.order = [plan.order[0], plan.order[3], plan.order[1], plan.order[2]];
  plan.edits.a = { deleted: [1], rotations: {} };
  const reordered = reorderVisiblePages(
    plan,
    visiblePages(plan, 'a').reverse(),
  );
  assert.deepEqual(
    reordered.order.map((page) => `${page.documentId}:${page.index}`),
    ['a:2', 'b:0', 'a:1', 'a:0'],
  );
  assert.deepEqual(
    visiblePages(reordered).map((page) => `${page.documentId}:${page.index}`),
    ['a:2', 'b:0', 'a:0'],
  );
});

test('undo after importing keeps new documents, and removing files clears references from every snapshot', async () => {
  const first = await fixture('a', [200, 300]);
  const second = await fixture('b', [400]);
  const start = reconcileWorkspace(emptyWorkspace, [first]);
  const changed = { ...start, edits: { a: { deleted: [1], rotations: {} } } };
  const history = commitHistory(createHistory(start), changed);
  const imported = reconcileWorkspaceHistory(history, [first, second]);
  assert.equal(visiblePages(undoHistory(imported).present).length, 3);
  const removed = reconcileWorkspaceHistory(imported, [second]);
  for (const snapshot of [
    ...removed.past,
    removed.present,
    ...removed.future,
  ]) {
    assert.deepEqual(snapshot.order, [{ documentId: 'b', index: 0 }]);
    assert.equal(snapshot.edits.a, undefined);
  }
});

test('invalid combined order and selections are rejected', async () => {
  const documents = [await fixture('a', [200, 300])];
  const plan = reconcileWorkspace(emptyWorkspace, documents);
  await assert.rejects(
    processWorkspace({
      documents,
      plan: { ...plan, order: [plan.order[0], plan.order[0]] },
      action: 'edited',
      selected: [],
    }),
    /Invalid combined/,
  );
  await assert.rejects(
    processWorkspace({
      documents,
      plan,
      action: 'extract',
      selected: [{ documentId: 'unknown', index: 0 }],
    }),
    /valid pages/,
  );
});

test('file sizes use decimal KB and MB instead of bytes', () => {
  assert.match(formatFileSize(1500), /^1[.,]5 KB$/);
  assert.match(formatFileSize(1_500_000), /^1[.,]5 MB$/);
  assert.match(formatFileSize(500), /^0[.,]5 KB$/);
});
