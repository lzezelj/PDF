export const MAX_PDF_BYTES = 4_000_000;
export const MAX_TOTAL_PDF_BYTES = 25_000_000;

export function pdfSizeIssue(
  bytes: number,
  currentTotal: number,
): string | null {
  if (bytes > MAX_PDF_BYTES) return 'This PDF exceeds the 4 MB per-file limit.';
  if (currentTotal + bytes > MAX_TOTAL_PDF_BYTES)
    return 'Adding this PDF would exceed the 25 MB total PDF limit. Remove a PDF first.';
  return null;
}
