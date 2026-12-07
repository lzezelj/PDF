import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRange,
  formatBox,
  styleAt,
  replaceText,
  layoutRichText,
} from '../src/pdf/richText.ts';
import { validTextOverlay } from '../src/pdf/textOverlays.ts';
const base = {
  id: 'a',
  text: 'hello world',
  size: 20,
  color: '#000000',
  x: 10,
  y: 100,
  width: 200,
};
test('range formatting changes only highlighted characters and whole-box changes update all spans', () => {
  let text = formatRange(base, 6, 11, {
    bold: true,
    size: 30,
    color: '#ff0000',
  });
  assert.equal(styleAt(text, 0).bold, false);
  assert.equal(styleAt(text, 6).bold, true);
  assert.equal(styleAt(text, 6).size, 30);
  assert.ok(validTextOverlay(text));
  text = formatRange(text, 7, 9, { italic: true, underline: true });
  assert.equal(styleAt(text, 6).italic, false);
  assert.equal(styleAt(text, 7).italic, true);
  text = formatBox(text, { bold: false, size: 24 });
  for (let i = 0; i < 11; i++) {
    assert.equal(styleAt(text, i).bold, false);
    assert.equal(styleAt(text, i).size, 24);
  }
  assert.equal(styleAt(text, 7).italic, true);
  assert.equal(
    validTextOverlay({
      ...text,
      spans: [{ start: 0, end: 12, style: { bold: true } }],
    }),
    false,
  );
});
test('text replacement shifts formatting, inherits insertion style and keeps Unicode offsets', () => {
  const text = formatRange(base, 6, 11, { italic: true });
  const next = replaceText(text, 'hello worlds!');
  assert.equal(styleAt(next, 12).italic, true);
  assert.equal(styleAt(next, 2).italic, false);
  assert.equal(styleAt(replaceText(text, 'hello earth'), 6).italic, true);
  const emoji = formatRange({ ...base, text: 'a??bc' }, 1, 3, { bold: true });
  assert.equal(styleAt(replaceText(emoji, 'a??zbc'), 3).bold, true);
});
test('mixed styles wrap with their own measured sizes and produce aligned baselines', () => {
  const text = formatRange({ ...base, text: 'aa bb', width: 50 }, 3, 5, {
    size: 40,
  });
  const layout = layoutRichText(
    text,
    (value, style) => (value.length * style.size) / 2,
  );
  assert.equal(layout.runs[0].text, 'aa');
  assert.equal(layout.runs.at(-1).text, 'bb');
  assert.ok(layout.runs.at(-1).y > 0);
  assert.ok(layout.height >= 72);
});

test('all PDF output routes retain mixed fonts, colour and underline after rotation', async () => {
  const { readFileSync } = await import('node:fs');
  const { PDFDocument, PDFName, decodePDFRawStream } = await import('pdf-lib');
  const { processWorkspace } = await import('../src/pdf/processWorkspace.ts');
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 400]);
  const document = {
    id: 'a',
    file: new File([await pdf.save()], 'source.pdf'),
    pages: 1,
  };
  const styled = formatRange({ ...base, rotation: 45 }, 6, 11, {
    bold: true,
    italic: true,
    underline: true,
    color: '#ff0000',
  });
  const plan = {
    order: [{ documentId: 'a', index: 0 }],
    edits: { a: { deleted: [], rotations: {}, texts: { 0: [styled] } } },
  };
  const fontBytes = Object.fromEntries(
    [
      ['regular', 'Regular'],
      ['bold', 'Bold'],
      ['italic', 'Italic'],
      ['boldItalic', 'BoldItalic'],
    ].map(([key, file]) => [
      key,
      new Uint8Array(
        readFileSync(
          new URL(
            `../public/fonts/LiberationSans-${file}.ttf`,
            import.meta.url,
          ),
        ),
      ),
    ]),
  );
  for (const action of ['extract', 'pages', 'merge', 'edited']) {
    const [output] = await processWorkspace({
      documents: [document],
      plan,
      action,
      selected: plan.order,
      fontBytes,
    });
    const result = await PDFDocument.load(output.bytes),
      page = result.getPage(0),
      fonts = page.node.Resources().lookup(PDFName.of('Font'));
    const names = fonts
      .values()
      .map((ref) =>
        String(result.context.lookup(ref).get(PDFName.of('BaseFont'))),
      );
    assert.ok(names.some((name) => name.includes('LiberationSans-BoldItalic')));
    assert.ok(names.some((name) => name.includes('LiberationSans-')));
    const contents = page.node.Contents();
    const operators = Array.from({ length: contents.size() }, (_, i) =>
      Buffer.from(
        decodePDFRawStream(result.context.lookup(contents.get(i))).decode(),
      ).toString(),
    ).join('');
    assert.ok(operators.includes('1 0 0 rg'));
    assert.match(operators, / l[\r\n]/);
  }
});
