import { PDFDocument } from 'pdf-lib';

export type SplitMode = 'extract' | 'ranges' | 'pages';
export type SplitRequest = { file: File; mode: SplitMode; ranges: string };
export type PdfOutput = { name: string; bytes: Uint8Array<ArrayBuffer> };

export function parsePages(value: string, count: number): number[] {
  const pages: number[] = [];
  for (const token of value.split(',')) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token.trim());
    if (!match) throw new Error('Use page numbers or ranges, such as 1, 3-5.');
    const first = Number(match[1]);
    const last = Number(match[2] ?? match[1]);
    if (
      !Number.isSafeInteger(first) ||
      !Number.isSafeInteger(last) ||
      first < 1 ||
      last < first ||
      last > count
    ) {
      throw new Error(
        `Pages must be between 1 and ${count}, with ranges in ascending order.`,
      );
    }
    for (let page = first; page <= last; page += 1) {
      if (pages.includes(page - 1))
        throw new Error('A page may appear only once within an output PDF.');
      pages.push(page - 1);
    }
  }
  return pages;
}

export async function splitPdf({
  file,
  mode,
  ranges,
}: SplitRequest): Promise<PdfOutput[]> {
  const source = await PDFDocument.load(await file.arrayBuffer(), {
    throwOnInvalidObject: true,
  });
  const count = source.getPageCount();
  if (!count) throw new Error('This PDF contains no pages.');
  const groups =
    mode === 'pages'
      ? source.getPageIndices().map((index) => [index])
      : (mode === 'ranges' ? ranges.split(';') : [ranges]).map((value) =>
          parsePages(value, count),
        );
  const outputs: PdfOutput[] = [];
  for (const [index, group] of groups.entries()) {
    const document = await PDFDocument.create();
    for (const page of await document.copyPages(source, group))
      document.addPage(page);
    outputs.push({
      name:
        mode === 'extract'
          ? 'extracted.pdf'
          : `${mode === 'pages' ? 'page' : 'part'}-${index + 1}.pdf`,
      bytes: new Uint8Array(await document.save()),
    });
  }
  return outputs;
}
