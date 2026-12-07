import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { compressWorkspace, jpegDimensions } from '../src/pdf/compression.ts';
async function source() {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++)
    pdf.addPage([210 + i * 10, 297]).drawText(`Searchable text ${i + 1}`);
  const bytes = await pdf.save({ useObjectStreams: false });
  const document = { id: 'a', file: new File([bytes], 'source.pdf'), pages: 3 };
  return {
    documents: [document],
    plan: {
      order: [0, 1, 2].map((index) => ({ documentId: 'a', index })),
      edits: {},
    },
    selected: [{ documentId: 'a', index: 0 }],
    targetBytes: 1,
    scope: 'visible',
  };
}
function operators(pdf) {
  const contents = pdf.getPage(0).node.Contents();
  return Array.from({ length: contents.size() }, (_, i) =>
    Buffer.from(
      decodePDFRawStream(pdf.context.lookup(contents.get(i))).decode(),
    ).toString(),
  ).join('');
}
test('structural compression reduces uncompressed PDFs while retaining text, page order and immutable sources', async () => {
  const request = await source(),
    original = await request.documents[0].file.arrayBuffer();
  const result = await compressWorkspace(request);
  assert.ok(result.bytes.length < original.byteLength);
  assert.equal(result.inputBytes, original.byteLength);
  assert.equal(result.targetMet, false);
  const pdf = await PDFDocument.load(result.bytes);
  assert.equal(pdf.getPageCount(), 3);
  assert.ok(
    operators(pdf)
      .toLowerCase()
      .includes(Buffer.from('Searchable text 1').toString('hex')),
  );
  assert.ok(
    pdf.getPage(0).node.Resources().lookup(PDFName.of('Font')).keys().length,
  );
  assert.deepEqual(
    new Uint8Array(await request.documents[0].file.arrayBuffer()),
    new Uint8Array(original),
  );
});
test('both compression scopes follow current filter, selection order and page edits', async () => {
  const request = await source();
  request.plan.order.reverse();
  request.plan.edits = { a: { deleted: [1], rotations: { 2: 90 } } };
  const all = await compressWorkspace(request);
  const pdf = await PDFDocument.load(all.bytes);
  assert.deepEqual(
    pdf.getPages().map((page) => page.getWidth()),
    [230, 210],
  );
  assert.equal(pdf.getPage(0).getRotation().angle, 90);
  const selected = await compressWorkspace({
    ...request,
    scope: 'selected',
    selected: [{ documentId: 'a', index: 2 }],
  });
  assert.equal((await PDFDocument.load(selected.bytes)).getPageCount(), 1);
  assert.equal(
    (await PDFDocument.load(selected.bytes)).getPage(0).getWidth(),
    230,
  );
  assert.equal(selected.name, 'source (Compressed).pdf');
});
test('already-small files never grow, unreachable targets are reported, invalid targets are rejected', async () => {
  const request = await source();
  const result = await compressWorkspace({
    ...request,
    targetBytes: 1_000_000,
  });
  assert.ok(result.bytes.length <= result.inputBytes);
  assert.equal(result.targetMet, true);
  assert.equal(result.attempts, 0);
  await assert.rejects(
    compressWorkspace({ ...request, targetBytes: 0 }),
    /target size/,
  );
  await assert.rejects(
    compressWorkspace({ ...request, scope: 'selected', selected: [] }),
    /Select valid/,
  );
});
test('JPEG eligibility checks reject EXIF, profiles, invalid headers and decompression-sized images', () => {
  const jpeg = (width, height, extra = []) =>
    new Uint8Array([
      255,
      216,
      ...extra,
      255,
      192,
      0,
      17,
      8,
      height >> 8,
      height & 255,
      width >> 8,
      width & 255,
      3,
      1,
      17,
      0,
      2,
      17,
      0,
      3,
      17,
      0,
      255,
      218,
    ]);
  assert.deepEqual(jpegDimensions(jpeg(640, 480)), { width: 640, height: 480 });
  assert.equal(jpegDimensions(jpeg(640, 480, [255, 225, 0, 2])), null);
  assert.equal(jpegDimensions(jpeg(640, 480, [255, 226, 0, 2])), null);
  assert.equal(jpegDimensions(jpeg(6000, 6000)), null);
  assert.equal(
    jpegDimensions(new Uint8Array([255, 216, 255, 192, 0, 80])),
    null,
  );
});

test('compression never falls back to original bytes after redaction', async () => {
  const request = await source();
  const image = new Blob(
    [
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
        'base64',
      ),
    ],
    { type: 'image/png' },
  );
  request.plan.edits = {
    a: {
      deleted: [],
      rotations: {},
      redactions: {
        0: {
          id: 'redacted',
          image,
          color: '#ffffff',
          x: 0,
          y: 0,
          width: 210,
          height: 297,
          rotation: 0,
          points: [
            { x: 0, y: 0 },
            { x: 210, y: 0 },
            { x: 210, y: 297 },
            { x: 0, y: 297 },
          ],
        },
      },
    },
  };
  const result = await compressWorkspace({
    ...request,
    scope: 'selected',
    targetBytes: 1_000_000,
  });
  const pdf = await PDFDocument.load(result.bytes);
  assert.equal(pdf.getPageCount(), 1);
  assert.equal(
    pdf.getPage(0).node.Resources().lookup(PDFName.of('Font')).keys().length,
    0,
  );
  assert.equal(
    operators(pdf)
      .toLowerCase()
      .includes(Buffer.from('Searchable text 1').toString('hex')),
    false,
  );
  assert.equal(
    pdf.getPage(0).node.Resources().lookup(PDFName.of('XObject')).keys().length,
    1,
  );
});
