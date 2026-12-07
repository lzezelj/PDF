import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { applyPageEdits } from '../src/pdf/pageEdits.ts';
import { processWorkspace } from '../src/pdf/processWorkspace.ts';
import { moveArea, orientArea, validArea } from '../src/pdf/areaOverlays.ts';
import {
  createHistory,
  commitHistory,
  undoHistory,
  redoHistory,
} from '../src/shared/history.ts';

const image = new Blob(
  [
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
      'base64',
    ),
  ],
  { type: 'image/png' },
);
const cover = {
  id: 'cover',
  color: '#ffffff',
  points: [
    { x: 10, y: 20 },
    { x: 70, y: 20 },
    { x: 40, y: 80 },
  ],
  x: 10,
  y: 20,
  width: 60,
  height: 60,
  rotation: 0,
};
const piece = { ...moveArea(cover, 100, 0), id: 'piece', image };
function contents(pdf) {
  return pdf
    .getPage(0)
    .node.Contents()
    .asArray()
    .map((ref) =>
      Buffer.from(
        decodePDFRawStream(pdf.context.lookup(ref)).decode(),
      ).toString(),
    )
    .join('\n');
}

test('visual area covers and image pieces survive all workspace PDF outputs without removing original content', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 200]).drawText('Original remains recoverable');
  const bytes = await pdf.save(),
    file = new File([bytes], 'source.pdf');
  const documents = [{ id: 'a', file, pages: 1 }],
    plan = {
      order: [{ documentId: 'a', index: 0 }],
      edits: {
        a: { deleted: [], rotations: { 0: 90 }, areas: { 0: [cover, piece] } },
      },
    };
  for (const action of ['extract', 'pages', 'merge', 'edited']) {
    const [output] = await processWorkspace({
      documents,
      plan,
      selected: plan.order,
      action,
    });
    const result = await PDFDocument.load(output.bytes),
      stream = contents(result);
    assert.match(stream, /10 20 m\s+70 20 l\s+40 80 l\s+h\s+f/);
    assert.match(stream, /1 1 1 rg/);
    assert.match(stream, /110 20 cm/);
    assert.match(stream, / Do/);
    assert.match(stream, /Tj/); // Visual covering does not remove original text operators.
    assert.equal(result.getPage(0).getRotation().angle, 90);
    assert.equal(
      result.getPage(0).node.Resources().lookup(PDFName.of('XObject')).asMap()
        .size,
      1,
    );
  }
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes);
});

test('visual area history shares immutable image bytes and movement preserves freehand geometry', () => {
  const history = commitHistory(createHistory([cover]), [cover, piece]);
  const moved = moveArea(piece, 12, -7),
    next = commitHistory(history, [cover, moved]);
  assert.equal(next.past[1][1].image, next.present[1].image);
  assert.equal(undoHistory(next).present[1].x, piece.x);
  assert.equal(redoHistory(undoHistory(next)).present[1].x, moved.x);
  assert.deepEqual(
    moved.points,
    piece.points.map((p) => ({ x: p.x + 12, y: p.y - 7 })),
  );
  const oriented = orientArea(piece, 90);
  assert.equal(oriented.rotation, 90);
  assert.equal(oriented.image, image);
  const roundtrip = orientArea(oriented, 0);
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(roundtrip.points[i].x - piece.points[i].x) < 1e-8);
    assert.ok(Math.abs(roundtrip.points[i].y - piece.points[i].y) < 1e-8);
  }
});

test('invalid visual edit metadata and pages are rejected before export', async () => {
  assert.equal(validArea(cover), true);
  assert.equal(validArea(piece), true);
  for (const patch of [
    { width: 0 },
    { rotation: 360 },
    { color: 'red' },
    { points: [] },
    {
      points: [
        { x: NaN, y: 0 },
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    },
    { image: new Blob(['bad'], { type: 'text/plain' }) },
  ]) {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    await assert.rejects(
      applyPageEdits(pdf, {
        deleted: [],
        rotations: {},
        areas: { 0: [{ ...cover, ...patch }] },
      }),
      /Invalid visual/,
    );
  }
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await assert.rejects(
    applyPageEdits(pdf, { deleted: [], rotations: {}, areas: { 2: [cover] } }),
    /Invalid visual edit page/,
  );
});
