import type { EditorFontBytes } from '../fonts/fontTypes';
import { PDFDocument } from 'pdf-lib';
import { documentStem, downloadFilename } from '../files/documentName.ts';
import { applyPageEdits } from './pageEdits.ts';
import { pageKey, validateWorkspace, visiblePages } from './workspacePlan.ts';
import type {
  PageReference,
  WorkspaceDocument,
  WorkspacePlan,
} from './workspacePlan';
import type { PdfOutput } from './splitPdf';

export type WorkspaceRequest = {
  documents: WorkspaceDocument[];
  plan: WorkspacePlan;
  action: 'extract' | 'pages' | 'edited' | 'merge';
  selected: PageReference[];
  documentId?: string;
  fontBytes?: EditorFontBytes;
};

export async function processWorkspace(
  request: WorkspaceRequest,
): Promise<PdfOutput[]> {
  const { documents, plan, action, selected, documentId = '' } = request;
  validateWorkspace(plan, documents);
  const available = visiblePages(plan, documentId);
  const selectedKeys = new Set(selected.map(pageKey));
  const allKeys = new Set(available.map(pageKey));
  if (
    (action === 'extract' || action === 'pages') &&
    (!selected.length ||
      selectedKeys.size !== selected.length ||
      selected.some((page) => !allKeys.has(pageKey(page))))
  )
    throw new Error('Select valid pages first.');
  const pages =
    action === 'extract' || action === 'pages'
      ? available.filter((page) => selectedKeys.has(pageKey(page)))
      : available;
  if (!pages.length) throw new Error('Keep at least one page in the PDF.');
  const sources = new Map<string, PDFDocument>();
  for (const document of documents) {
    if (!pages.some((page) => page.documentId === document.id)) continue;
    try {
      const source = await PDFDocument.load(await document.file.arrayBuffer(), {
        throwOnInvalidObject: true,
      });
      if (source.getPageCount() !== document.pages)
        throw new Error('Page count changed');
      await applyPageEdits(source, plan.edits[document.id], request.fontBytes);
      sources.set(document.id, source);
    } catch {
      throw new Error(
        `${document.file.name}: could not read or edit this PDF.`,
      );
    }
  }
  const outputs: PdfOutput[] = [];
  for (const group of action === 'pages'
    ? pages.map((page) => [page])
    : [pages]) {
    const output = await PDFDocument.create();
    const copiedPages = new Map<string, ReturnType<PDFDocument['getPage']>>();
    for (const documentId of new Set(group.map((page) => page.documentId))) {
      const source = sources.get(documentId);
      if (!source) throw new Error('Source document is unavailable.');
      const references = group.filter((page) => page.documentId === documentId);
      const copies = await output.copyPages(
        source,
        references.map((page) => page.index),
      );
      references.forEach((page, index) =>
        copiedPages.set(pageKey(page), copies[index]),
      );
    }
    for (const page of group) output.addPage(copiedPages.get(pageKey(page))!);
    const first = group[0];
    const prefix =
      documents.length > 1
        ? `document-${documents.findIndex(({ id }) => id === first.documentId) + 1}-`
        : '';
    const name =
      action === 'pages'
        ? `${prefix}page-${first.index + 1}.pdf`
        : action === 'extract'
          ? 'extracted.pdf'
          : action === 'merge'
            ? 'merged.pdf'
            : downloadFilename(
                `${new Set(group.map((page) => page.documentId)).size === 1 ? documentStem(documents.find(({ id }) => id === first.documentId)!) : 'Combined documents'} (Edited)`,
                'pdf',
              );
    outputs.push({ name, bytes: new Uint8Array(await output.save()) });
  }
  return outputs;
}
