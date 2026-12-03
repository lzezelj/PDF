import assert from 'node:assert/strict';
import test from 'node:test';
import { degrees, PDFDocument } from 'pdf-lib';
import { processPages } from '../src/pdf/pageOperations.ts';
import { mergePdfs } from '../src/pdf/mergePdfs.ts';

async function fixture() {
  const document = await PDFDocument.create();
  [200, 300, 400].forEach((width) => document.addPage([width, 500]));
  document.getPage(2).setRotation(degrees(270));
  return new File([await document.save()], 'source.pdf');
}
async function run(action, selected, rotation = 90) {
  const file = await fixture();
  const original = await file.arrayBuffer();
  const outputs = await processPages({ file, action, selected, rotation });
  assert.deepEqual(await file.arrayBuffer(), original);
  return Promise.all(
    outputs.map(async ({ bytes, name }) => ({
      name,
      pdf: await PDFDocument.load(bytes),
    })),
  );
}
test('extracts selected pages in original document order', async () => {
  const [{ pdf }] = await run('extract', [2, 0]);
  assert.deepEqual(
    pdf.getPages().map((page) => page.getWidth()),
    [200, 400],
  );
});
test('deletes only selected pages from the exported copy', async () => {
  const [{ pdf }] = await run('delete', [1]);
  assert.deepEqual(
    pdf.getPages().map((page) => page.getWidth()),
    [200, 400],
  );
  assert.equal(pdf.getPage(1).getRotation().angle, 270);
});
test('rotates only selected pages relative to existing rotation', async () => {
  for (const rotation of [90, 180, 270]) {
    const [{ pdf }] = await run('rotate', [2], rotation);
    assert.deepEqual(
      pdf.getPages().map((page) => page.getRotation().angle),
      [0, 0, (270 + rotation) % 360],
    );
  }
});
test('splits selected pages into individually named outputs', async () => {
  const outputs = await run('pages', [2, 0]);
  assert.deepEqual(
    outputs.map(({ name }) => name),
    ['page-1.pdf', 'page-3.pdf'],
  );
  assert.deepEqual(
    outputs.map(({ pdf }) => pdf.getPageCount()),
    [1, 1],
  );
  assert.deepEqual(
    outputs.map(({ pdf }) => pdf.getPage(0).getWidth()),
    [200, 400],
  );
});
test('rejects deleting all pages and invalid selections or rotations', async () => {
  await assert.rejects(run('delete', [0, 1, 2]), /at least one/);
  for (const selected of [[], [-1], [3], [0, 0], [1.5]])
    await assert.rejects(run('extract', selected), /valid pages/);
  await assert.rejects(run('rotate', [0], 45), /90, 180, or 270/);
});

test('workspace edits are included in full export, extraction, splitting, and merging', async () => {
  const file = await fixture();
  const before = await file.arrayBuffer();
  const edits = { deleted: [1], rotations: { 0: 90, 2: 90 } };
  for (const action of ['edited', 'extract', 'pages']) {
    const outputs = await processPages({
      file,
      action,
      selected: action === 'edited' ? [] : [0, 2],
      rotation: 90,
      edits,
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
      [200, 400],
    );
    assert.deepEqual(
      pages.map((page) => page.getRotation().angle),
      [90, 0],
    );
  }
  const merged = await PDFDocument.load(
    await mergePdfs([file, file], [edits, undefined]),
  );
  assert.deepEqual(
    merged.getPages().map((page) => page.getWidth()),
    [200, 400, 200, 300, 400],
  );
  assert.deepEqual(
    merged.getPages().map((page) => page.getRotation().angle),
    [90, 0, 0, 0, 270],
  );
  assert.deepEqual(await file.arrayBuffer(), before);
});

test('rejects deleted-page selection, deleting the last page, and invalid edit plans', async () => {
  const file = await fixture();
  const request = {
    file,
    action: 'extract',
    selected: [1],
    rotation: 90,
    edits: { deleted: [1], rotations: {} },
  };
  await assert.rejects(processPages(request), /valid pages/);
  for (const edits of [
    { deleted: [0, 1, 2], rotations: {} },
    { deleted: [5], rotations: {} },
    { deleted: [], rotations: { 0: 45 } },
  ]) {
    await assert.rejects(processPages({ ...request, action: 'edited', edits }));
  }
});

test('reordered workspace pages keep their order and rotations in every export', async () => {
  const file = await fixture();
  const edits = { deleted: [1], rotations: { 0: 90 }, order: [2, 1, 0] };
  for (const action of ['edited', 'extract', 'pages']) {
    const outputs = await processPages({
      file,
      action,
      selected: [0, 2],
      rotation: 90,
      edits,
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
      [400, 200],
    );
    assert.deepEqual(
      pages.map((page) => page.getRotation().angle),
      [270, 90],
    );
  }
  const merged = await PDFDocument.load(await mergePdfs([file, file], [edits]));
  assert.deepEqual(
    merged.getPages().map((page) => page.getWidth()),
    [400, 200, 200, 300, 400],
  );
});

test('rejects incomplete or duplicate page ordering', async () => {
  for (const order of [
    [0, 0, 2],
    [0, 1],
    [0, 1, 9],
  ]) {
    await assert.rejects(
      processPages({
        file: await fixture(),
        action: 'edited',
        selected: [],
        rotation: 90,
        edits: { deleted: [], rotations: {}, order },
      }),
      /Invalid page order/,
    );
  }
});
