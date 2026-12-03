import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePdfFile } from '../src/pdf/validateFile.ts';

test('accepts a PDF header regardless of filename or MIME type', async () => {
  assert.equal(
    await validatePdfFile(new File(['%PDF-1.7'], 'document.bin')),
    null,
  );
});

test('rejects empty files and renamed non-PDF files', async () => {
  assert.match(await validatePdfFile(new File([], 'empty.pdf')), /empty/);
  assert.match(
    await validatePdfFile(
      new File(['hello'], 'fake.pdf', { type: 'application/pdf' }),
    ),
    /PDF header/,
  );
});

test('rejects short headers', async () => {
  assert.match(
    await validatePdfFile(new File(['%PDF'], 'short.pdf')),
    /PDF header/,
  );
});

test('reports file reading failures', async () => {
  const file = new File(['%PDF-'], 'unreadable.pdf');
  file.slice = () => {
    throw new Error('Read failed');
  };
  assert.match(await validatePdfFile(file), /could not be read/);
});
