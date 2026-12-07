import type { EditorFontBytes } from '../fonts/fontTypes';
import { degrees, PDFDocument } from 'pdf-lib';
import type { PdfOutput } from './splitPdf';
import { applyPageEdits } from './pageEdits.ts';
import type { PageEdits } from './pageEdits';

export type PageAction = 'extract' | 'delete' | 'rotate' | 'pages' | 'edited';
export type PageRequest = {
  file: File;
  action: PageAction;
  selected: number[];
  rotation: 90 | 180 | 270;
  edits?: PageEdits;
  fontBytes?: EditorFontBytes;
};

export async function processPages({
  file,
  action,
  selected,
  rotation,
  edits,
  fontBytes,
}: PageRequest): Promise<PdfOutput[]> {
  const source = await PDFDocument.load(await file.arrayBuffer(), {
    throwOnInvalidObject: true,
  });
  const count = source.getPageCount();
  const retained = await applyPageEdits(source, edits, fontBytes);
  if (action === 'edited') {
    const output = await PDFDocument.create();
    for (const page of await output.copyPages(source, retained))
      output.addPage(page);
    return [{ name: 'edited.pdf', bytes: new Uint8Array(await output.save()) }];
  }
  const selection = new Set(selected);
  if (
    !selected.length ||
    selection.size !== selected.length ||
    selected.some(
      (index) =>
        !Number.isInteger(index) ||
        index < 0 ||
        index >= count ||
        !retained.includes(index),
    )
  ) {
    throw new Error('Select valid pages first.');
  }
  const ordered = retained.filter((index) => selection.has(index));
  const remaining = retained.filter((index) => !selection.has(index));
  if (action === 'delete' && !remaining.length)
    throw new Error('Keep at least one page in the PDF.');
  if (action === 'rotate') {
    if (![90, 180, 270].includes(rotation))
      throw new Error('Choose a rotation of 90, 180, or 270 degrees.');
    for (const index of ordered) {
      const page = source.getPage(index);
      page.setRotation(degrees((page.getRotation().angle + rotation) % 360));
    }
    const output = await PDFDocument.create();
    for (const page of await output.copyPages(source, retained))
      output.addPage(page);
    return [
      { name: 'rotated.pdf', bytes: new Uint8Array(await output.save()) },
    ];
  }
  const groups =
    action === 'pages'
      ? ordered.map((index) => [index])
      : [action === 'delete' ? remaining : ordered];
  const results: PdfOutput[] = [];
  for (const group of groups) {
    const output = await PDFDocument.create();
    for (const page of await output.copyPages(source, group))
      output.addPage(page);
    results.push({
      name:
        action === 'pages'
          ? `page-${group[0] + 1}.pdf`
          : action === 'delete'
            ? 'pages-deleted.pdf'
            : 'extracted.pdf',
      bytes: new Uint8Array(await output.save()),
    });
  }
  return results;
}
