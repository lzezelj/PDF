import { EncryptedPDFError, PDFDocument } from 'pdf-lib';

export async function inspectPdf(file: File) {
  try {
    const document = await PDFDocument.load(await file.arrayBuffer(), {
      throwOnInvalidObject: true,
    });
    const count = document.getPageCount();
    if (count === 0) throw new Error('No pages');
    // Force page-tree traversal as part of validation.
    for (const page of document.getPages()) page.getSize();
    return count;
  } catch (error) {
    if (
      error instanceof EncryptedPDFError ||
      (error instanceof Error &&
        error.message === new EncryptedPDFError().message)
    ) {
      throw new Error('Encrypted PDFs are not supported.');
    }
    throw new Error('This PDF is unreadable, damaged, or unsupported.');
  }
}
