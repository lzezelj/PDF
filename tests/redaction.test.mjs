import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PDFDocument,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';
import { processWorkspace } from '../src/pdf/processWorkspace.ts';
import { processPages } from '../src/pdf/pageOperations.ts';
import { mergePdfs } from '../src/pdf/mergePdfs.ts';

const secret = 'REMOVE_THIS_SECRET_78429';
const image = new Blob(
  [
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
      'base64',
    ),
  ],
  { type: 'image/png' },
);
const base = {
  id: 'redacted',
  image,
  color: '#ffffff',
  points: [
    { x: 0, y: 0 },
    { x: 300, y: 0 },
    { x: 300, y: 200 },
    { x: 0, y: 200 },
  ],
  x: 0,
  y: 0,
  width: 300,
  height: 200,
  rotation: 0,
};
async function source() {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([300, 200]);
  page.drawText(secret);
  page.node.set(
    PDFName.of('Annots'),
    pdf.context.obj([
      pdf.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [0, 0, 20, 20],
        Contents: secret,
      }),
    ]),
  );
  await pdf.attach(new TextEncoder().encode(secret), 'private.txt');
  pdf.setTitle(secret);
  return new File([await pdf.save()], 'source.pdf');
}
async function verify(bytes) {
  const pdf = await PDFDocument.load(bytes),
    page = pdf.getPage(0);
  assert.equal(page.node.Annots()?.size() ?? 0, 0);
  assert.equal(
    page.node
      .Resources()
      .lookupMaybe(PDFName.of('Font'), (await import('pdf-lib')).PDFDict)
      ?.asMap().size ?? 0,
    0,
  );
  assert.equal(
    page.node.Resources().lookup(PDFName.of('XObject')).asMap().size,
    1,
  );
  assert.equal(pdf.catalog.get(PDFName.of('Names')), undefined);
  assert.notEqual(pdf.getTitle(), secret);
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    const text =
      object instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')
        : object.toString();
    assert.ok(!text.includes(secret));
    assert.ok(
      !text.includes(Buffer.from(secret).toString('hex').toUpperCase()),
    );
  }
}

test('all PDF output routes omit original text, annotations, attachments and metadata on rebuilt pages', async () => {
  const file = await source(),
    original = await file.arrayBuffer();
  const edits = { deleted: [], rotations: {}, redactions: { 0: base } };
  const documents = [{ id: 'a', file, pages: 1 }],
    plan = { order: [{ documentId: 'a', index: 0 }], edits: { a: edits } };
  for (const action of ['extract', 'pages', 'merge', 'edited']) {
    const outputs = await processWorkspace({
      documents,
      plan,
      selected: plan.order,
      action,
    });
    await verify(outputs[0].bytes);
  }
  for (const action of ['edited', 'rotate', 'extract', 'pages']) {
    const outputs = await processPages({
      file,
      edits,
      selected: [0],
      action,
      rotation: 90,
    });
    await verify(outputs[0].bytes);
  }
  const blank = await PDFDocument.create();
  blank.addPage();
  await verify(
    await mergePdfs(
      [file, new File([await blank.save()], 'blank.pdf')],
      [edits, undefined],
    ),
  );
  assert.deepEqual(await file.arrayBuffer(), original);
});
