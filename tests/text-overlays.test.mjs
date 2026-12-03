import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib';
import { processWorkspace } from '../src/pdf/processWorkspace.ts';
import { applyPageEdits } from '../src/pdf/pageEdits.ts';
import { textSupported } from '../src/pdf/textOverlays.ts';

const fontBytes = readFileSync(
  new URL('../public/fonts/LiberationSans-Regular.ttf', import.meta.url),
);
const overlay = {
  id: 'label',
  text: 'Overlay',
  x: 25,
  y: 30,
  size: 24,
  color: '#ff0000',
  rotation: 45,
};
function pageContents(document, index = 0) {
  const contents = document.getPage(index).node.Contents();
  if (!contents) return '';
  return contents
    .asArray()
    .map((reference) =>
      Buffer.from(
        decodePDFRawStream(document.context.lookup(reference)).decode(),
      ).toString(),
    )
    .join('\n');
}
test('all workspace PDF outputs retain overlay text, font, colour, position and rotation without changing originals', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 300]);
  const bytes = await pdf.save();
  const file = new File([bytes], 'source.pdf');
  const documents = [{ id: 'a', file, pages: 1 }];
  const plan = {
    order: [{ documentId: 'a', index: 0 }],
    edits: {
      a: { deleted: [], rotations: { 0: 90 }, texts: { 0: [overlay] } },
    },
  };
  for (const action of ['extract', 'pages', 'merge', 'edited']) {
    const outputs = await processWorkspace({
      documents,
      plan,
      selected: plan.order,
      action,
      fontBytes,
    });
    const result = await PDFDocument.load(outputs[0].bytes);
    const contents = pageContents(result);
    const font = result.context.lookup(
      result
        .getPage(0)
        .node.Resources()
        .lookup(PDFName.of('Font'))
        .asMap()
        .values()
        .next().value,
    );
    assert.match(font.toString(), /LiberationSans/);
    assert.match(font.toString(), /ToUnicode/);
    assert.match(contents, /24 Tf/);
    assert.match(contents, /1 0 0 rg/);
    assert.match(contents, /0\.707106/);
    assert.match(contents, /25 30 Tm/);
    assert.equal(result.getPage(0).getRotation().angle, 90);
  }
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes);
  assert(
    !pageContents(await PDFDocument.load(bytes)).includes('4F7665726C6179'),
  );
});
test('text validation accepts font-supported text and multiline; rejects missing glyphs and invalid metadata', async () => {
  assert(textSupported('Caf\u00e9 \u20ac \u2014'));
  assert(textSupported('line\nbreak'));
  assert(!textSupported('\u{1f600}'));
  assert(textSupported(''));
  const pdf = await PDFDocument.create();
  pdf.addPage();
  for (const invalid of [
    { text: '\u{1f600}' },
    { size: 0 },
    { color: 'red' },
    { x: Infinity },
  ]) {
    await assert.rejects(
      async () =>
        await applyPageEdits(
          pdf,
          {
            deleted: [],
            rotations: {},
            texts: { 0: [{ ...overlay, ...invalid }] },
          },
          fontBytes,
        ),
      /Invalid or unsupported text/,
    );
  }
  await applyPageEdits(
    pdf,
    {
      deleted: [],
      rotations: {},
      texts: { 0: [{ ...overlay, text: 'Caf\u00e9 \u20ac \u2014' }] },
    },
    fontBytes,
  );
});
