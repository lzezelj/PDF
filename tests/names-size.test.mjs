import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { processWorkspace } from '../src/pdf/processWorkspace.ts';
import { documentName, downloadFilename } from '../src/files/documentName.ts';
import { editedSizeKey } from '../src/pdf/editedSizeKey.ts';

test('output filename choices keep original sources and format extensions unchanged', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const file = new File([await pdf.save()], 'original.pdf');
  const document = { id: 'a', file, pages: 1 };
  const plan = { order: [{ documentId: 'a', index: 0 }], edits: {} };
  for (const [action, name] of [
    ['extract', 'extracted.pdf'],
    ['pages', 'page-1.pdf'],
    ['edited', 'original (Edited).pdf'],
  ])
    assert.equal(
      (
        await processWorkspace({
          documents: [document],
          plan,
          action,
          selected: plan.order,
        })
      )[0].name,
      name,
    );
  assert.equal(file.name, 'original.pdf');
  assert.equal(documentName(document), 'original.pdf');
  assert.equal(downloadFilename('../draft', 'pdf'), '..-draft.pdf');
  assert.equal(downloadFilename('Final.PDF', 'pdf'), 'Final.PDF');
  assert.equal(editedSizeKey(document, plan), null);
  assert.ok(
    editedSizeKey(document, {
      ...plan,
      edits: { a: { deleted: [], rotations: { 0: 90 } } },
    }),
  );
});
