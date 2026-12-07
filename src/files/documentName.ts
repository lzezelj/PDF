import type { PageReference } from '../pdf/workspacePlan';
import type { WorkspaceDocument } from '../pdf/workspacePlan';
export const documentName = (document: WorkspaceDocument) => document.file.name;
export const documentStem = (document: WorkspaceDocument) =>
  documentName(document).replace(/\.[^.]+$/, '') || 'document';
export function downloadFilename(value: string, extension: string): string {
  const clean = value
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/[. ]+$/, '')
    .slice(0, 160);
  return clean.toLowerCase().endsWith(`.${extension}`)
    ? clean
    : `${clean || 'document'}.${extension}`;
}

export function outputFilename(
  original: string,
  value: string,
  extension: string,
  suffix?: string,
): string {
  if (!value.trim()) return original;
  const name = downloadFilename(value, extension);
  return suffix
    ? `${name.slice(0, -(extension.length + 1))}-${suffix}.${extension}`
    : name;
}

export function workspaceFilename(
  documents: WorkspaceDocument[],
  pages: PageReference[],
  action: 'extract' | 'pages' | 'merge' | 'edited',
): string {
  const first = pages[0];
  if (action === 'extract') return 'extracted.pdf';
  if (action === 'merge') return 'merged.pdf';
  if (action === 'pages')
    return `${documents.length > 1 ? `document-${documents.findIndex(({ id }) => id === first.documentId) + 1}-` : ''}page-${first.index + 1}.pdf`;
  const source =
    new Set(pages.map((page) => page.documentId)).size === 1
      ? documentStem(documents.find(({ id }) => id === first.documentId)!)
      : 'Combined documents';
  return downloadFilename(`${source} (Edited)`, 'pdf');
}
