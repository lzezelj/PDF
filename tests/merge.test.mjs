import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, degrees } from 'pdf-lib';
import { mergePdfs } from '../src/pdf/mergePdfs.ts';

async function fixture(name, widths) {
  const document = await PDFDocument.create();
  for (const width of widths) document.addPage([width, 500]);
  document.getPage(0).setRotation(degrees(90));
  return new File([await document.save()], name, { type: 'application/pdf' });
}

test('merges all pages in document order without changing originals', async () => {
  const first = await fixture('first.pdf', [200, 300]);
  const second = await fixture('second.pdf', [400]);
  const before = await first.arrayBuffer();
  const merged = await PDFDocument.load(await mergePdfs([first, second]));
  assert.deepEqual(
    merged.getPages().map((page) => page.getWidth()),
    [200, 300, 400],
  );
  assert.deepEqual(
    merged.getPages().map((page) => page.getRotation().angle),
    [90, 0, 90],
  );
  assert.deepEqual(await first.arrayBuffer(), before);
});

test('requires at least two documents', async () => {
  await assert.rejects(mergePdfs([]), /at least two/);
  await assert.rejects(
    mergePdfs([await fixture('one.pdf', [200])]),
    /at least two/,
  );
});

test('rejects malformed PDFs with the source filename', async () => {
  await assert.rejects(
    mergePdfs([
      await fixture('good.pdf', [200]),
      new File(['%PDF-1.7\n%%EOF'], 'broken.pdf'),
    ]),
    /broken.pdf: could not read or copy/,
  );
});

test('rejects PDFs declaring encryption without bypassing the encryption check', async () => {
  const document = await PDFDocument.create();
  document.addPage();
  document.context.trailerInfo.Encrypt = document.context.register(
    document.context.obj({}),
  );
  const encrypted = new File([await document.save()], 'encrypted.pdf');
  await assert.rejects(
    mergePdfs([await fixture('good.pdf', [200]), encrypted]),
    /encrypted.pdf: encrypted PDFs are not supported/,
  );
});
