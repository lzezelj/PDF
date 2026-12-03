import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, degrees } from 'pdf-lib';
import { inspectPdf } from '../src/pdf/inspectPdf.ts';
import { parsePages, splitPdf } from '../src/pdf/splitPdf.ts';

async function fixture() {
  const document = await PDFDocument.create();
  for (const width of [200, 300, 400]) document.addPage([width, 500]);
  document.getPage(2).setRotation(degrees(90));
  return new File([await document.save()], 'source.pdf');
}

test('inspection counts readable pages and rejects malformed PDFs', async () => {
  assert.equal(await inspectPdf(await fixture()), 3);
  await assert.rejects(
    inspectPdf(new File(['%PDF-1.7\n%%EOF'], 'broken.pdf')),
    /unreadable/,
  );
});

test('inspection rejects encryption immediately', async () => {
  const document = await PDFDocument.create();
  document.addPage();
  document.context.trailerInfo.Encrypt = document.context.register(
    document.context.obj({}),
  );
  await assert.rejects(
    inspectPdf(new File([await document.save()], 'encrypted.pdf')),
    /Encrypted PDFs/,
  );
});

test('page range parser preserves requested order and rejects invalid selections', () => {
  assert.deepEqual(parsePages('3, 1-2', 3), [2, 0, 1]);
  for (const value of [
    '',
    '0',
    '4',
    '3-1',
    '1,',
    '1,1',
    '1-2,2',
    '1.5',
    '-1',
    '1;2',
    '9007199254740993',
  ]) {
    assert.throws(() => parsePages(value, 3));
  }
});

test('extraction preserves selected page order, rotation, and original bytes', async () => {
  const file = await fixture();
  const before = await file.arrayBuffer();
  const outputs = await splitPdf({ file, mode: 'extract', ranges: '3,1' });
  assert.equal(outputs.length, 1);
  const result = await PDFDocument.load(outputs[0].bytes);
  assert.deepEqual(
    result.getPages().map((page) => page.getWidth()),
    [400, 200],
  );
  assert.equal(result.getPage(0).getRotation().angle, 90);
  assert.deepEqual(await file.arrayBuffer(), before);
});

test('splits into custom groups or one PDF per page', async () => {
  const file = await fixture();
  const groups = await splitPdf({ file, mode: 'ranges', ranges: '1-2;3' });
  assert.deepEqual(
    await Promise.all(
      groups.map(async ({ bytes }) =>
        (await PDFDocument.load(bytes)).getPageCount(),
      ),
    ),
    [2, 1],
  );
  const pages = await splitPdf({ file, mode: 'pages', ranges: '' });
  assert.deepEqual(
    pages.map(({ name }) => name),
    ['page-1.pdf', 'page-2.pdf', 'page-3.pdf'],
  );
  assert.deepEqual(
    await Promise.all(
      pages.map(async ({ bytes }) =>
        (await PDFDocument.load(bytes)).getPageCount(),
      ),
    ),
    [1, 1, 1],
  );
});

test('invalid custom groups fail instead of returning partial outputs', async () => {
  await assert.rejects(
    splitPdf({ file: await fixture(), mode: 'ranges', ranges: '1;4' }),
    /between 1 and 3/,
  );
});
