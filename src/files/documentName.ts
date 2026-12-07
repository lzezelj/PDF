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
