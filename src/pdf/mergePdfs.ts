import type { EditorFontBytes } from '../fonts/fontTypes';
import { EncryptedPDFError, PDFDocument } from 'pdf-lib';
import { applyPageEdits } from './pageEdits.ts';
import type { PageEdits } from './pageEdits';

export async function mergePdfs(
  files: File[],
  edits: (PageEdits | undefined)[] = [],
  fontBytes?: EditorFontBytes,
): Promise<Uint8Array> {
  if (files.length < 2) throw new Error('Choose at least two PDFs to merge.');
  const output = await PDFDocument.create();
  for (const [index, file] of files.entries()) {
    try {
      const source = await PDFDocument.load(await file.arrayBuffer());
      if (source.getPageCount() === 0) throw new Error('No pages');
      const retained = await applyPageEdits(source, edits[index], fontBytes);
      const pages = await output.copyPages(source, retained);
      for (const page of pages) output.addPage(page);
    } catch (error) {
      // pdf-lib's compiled errors can lose their subclass prototype.
      if (
        error instanceof EncryptedPDFError ||
        (error instanceof Error &&
          error.message === new EncryptedPDFError().message)
      ) {
        throw new Error(`${file.name}: encrypted PDFs are not supported.`);
      }
      throw new Error(
        `${file.name}: could not read or copy PDF pages. The file may be damaged or unsupported.`,
      );
    }
  }
  return output.save();
}
