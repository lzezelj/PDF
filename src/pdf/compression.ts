import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import type { PDFRef } from 'pdf-lib';
import { processWorkspace } from './processWorkspace.ts';
import type { WorkspaceRequest } from './processWorkspace';
import { visiblePages } from './workspacePlan.ts';
import { documentStem, downloadFilename } from '../files/documentName.ts';
export type CompressionRequest = Omit<WorkspaceRequest, 'action'> & {
  targetBytes: number;
  scope: 'visible' | 'selected';
};
export type CompressionResult = {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  inputBytes: number;
  targetBytes: number;
  targetMet: boolean;
  optimizedImages: number;
  skippedImages: number;
  attempts: number;
};
// Reject ambiguous/colour-managed JPEG headers before allocating decoded pixels.
export function jpegDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (bytes[0] !== 255 || bytes[1] !== 216) return null;
  let offset = 2;
  let dimensions: { width: number; height: number } | null = null;
  while (offset < bytes.length) {
    if (bytes[offset] !== 255) return null;
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === 218 || marker === 217) break;
    if (marker === 216 || marker === 1 || (marker >= 208 && marker <= 215))
      continue;
    if (offset + 2 > bytes.length) return null;
    const length = bytes[offset] * 256 + bytes[offset + 1],
      end = offset + length;
    if (length < 2 || end > bytes.length) return null;
    if (marker === 225 || marker === 226) return null;
    if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker)) {
      if (length < 8 || bytes[offset + 2] !== 8 || bytes[offset + 7] !== 3)
        return null;
      dimensions = {
        height: bytes[offset + 3] * 256 + bytes[offset + 4],
        width: bytes[offset + 5] * 256 + bytes[offset + 6],
      };
    }
    offset = end;
  }
  return dimensions &&
    dimensions.width > 0 &&
    dimensions.height > 0 &&
    dimensions.width * dimensions.height <= 20_000_000
    ? dimensions
    : null;
}
type ImageCandidate = {
  ref: PDFRef;
  stream: PDFRawStream;
  width: number;
  height: number;
};
function imagesIn(pdf: PDFDocument) {
  const images: ImageCandidate[] = [];
  let skipped = 0;
  for (const [ref, value] of pdf.context.enumerateIndirectObjects()) {
    if (
      !(value instanceof PDFRawStream) ||
      value.dict.get(PDFName.of('Subtype'))?.toString() !== '/Image'
    )
      continue;
    const dict = value.dict,
      width = Number(dict.get(PDFName.of('Width'))?.toString()),
      height = Number(dict.get(PDFName.of('Height'))?.toString());
    const dimensions = jpegDimensions(value.getContents());
    if (
      dict.get(PDFName.of('Filter'))?.toString() !== '/DCTDecode' ||
      dict.get(PDFName.of('ColorSpace'))?.toString() !== '/DeviceRGB' ||
      dict.get(PDFName.of('BitsPerComponent'))?.toString() !== '8' ||
      [
        'SMask',
        'Mask',
        'ImageMask',
        'Decode',
        'DecodeParms',
        'SMaskInData',
      ].some((key) => dict.has(PDFName.of(key))) ||
      !dimensions ||
      dimensions.width !== width ||
      dimensions.height !== height
    ) {
      skipped++;
      continue;
    }
    images.push({ ref, stream: value, width, height });
  }
  return { images, skipped };
}
export async function compressWorkspace(
  request: CompressionRequest,
  progress: (message: string) => void = () => {},
): Promise<CompressionResult> {
  if (!Number.isSafeInteger(request.targetBytes) || request.targetBytes < 1)
    throw new Error('Enter a target size greater than zero.');
  const action = request.scope === 'selected' ? 'extract' : 'edited';
  progress('Preparing current pages');
  const [working] = await processWorkspace({ ...request, action });
  const selectedKeys = new Set(
    request.selected.map((page) => `${page.documentId}:${page.index}`),
  );
  const pages = visiblePages(request.plan, request.documentId).filter(
    (page) =>
      request.scope === 'visible' ||
      selectedKeys.has(`${page.documentId}:${page.index}`),
  );
  const source = request.documents.find(
    (document) => document.id === pages[0]?.documentId,
  );
  let input = working.bytes;
  if (
    source &&
    !source.originalFile &&
    (source.kind ?? 'pdf') === 'pdf' &&
    pages.length === source.pages &&
    pages.every(
      (page, index) => page.documentId === source.id && page.index === index,
    )
  ) {
    const edits = request.plan.edits[source.id];
    if (
      !edits ||
      (!edits.deleted.length &&
        !Object.values(edits.rotations).some(Boolean) &&
        !Object.values(edits.texts ?? {}).some((texts) => texts.length) &&
        !Object.values(edits.areas ?? {}).some((areas) => areas.length) &&
        !Object.keys(edits.redactions ?? {}).length)
    )
      input = new Uint8Array(await source.file.arrayBuffer());
  }
  let best =
    input.byteLength < working.bytes.byteLength ? input : working.bytes;
  const inputBytes = input.byteLength;
  let optimizedImages = 0,
    attempts = 0;
  const pdf = await PDFDocument.load(working.bytes, {
    updateMetadata: false,
    throwOnInvalidObject: true,
  });
  const { images, skipped } = imagesIn(pdf);
  const failed = new Set<string>();
  const stem =
    new Set(pages.map((page) => page.documentId)).size === 1 && source
      ? documentStem(source)
      : 'Combined documents';
  const result = () => ({
    name: downloadFilename(`${stem} (Compressed)`, 'pdf'),
    bytes: best,
    inputBytes,
    targetBytes: request.targetBytes,
    targetMet: best.byteLength <= request.targetBytes,
    optimizedImages,
    skippedImages: skipped + failed.size,
    attempts,
  });
  if (best.byteLength <= request.targetBytes || !images.length) return result();
  if (
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap === 'undefined'
  )
    throw new Error(
      'Picture compression is unavailable in this browser. Try a current desktop browser.',
    );
  const settings = [
    [1, 0.9],
    [1, 0.72],
    [1, 0.5],
    [1, 0.35],
    [0.75, 0.65],
    [0.5, 0.55],
    [0.35, 0.45],
  ] as const;
  for (const [scale, quality] of settings) {
    attempts++;
    let changed = 0;
    for (const image of images) {
      progress(
        `Optimizing pictures: attempt ${attempts} of ${settings.length}, picture ${images.indexOf(image) + 1} of ${images.length}`,
      );
      pdf.context.assign(image.ref, image.stream);
      if (failed.has(image.ref.toString())) continue;
      let bitmap: ImageBitmap | undefined;
      let canvas: OffscreenCanvas | undefined;
      try {
        bitmap = await createImageBitmap(
          new Blob([new Uint8Array(image.stream.getContents())], {
            type: 'image/jpeg',
          }),
          { colorSpaceConversion: 'none' },
        );
        if (bitmap.width !== image.width || bitmap.height !== image.height)
          throw new Error('Image dimensions changed');
        const width = Math.max(1, Math.round(image.width * scale)),
          height = Math.max(1, Math.round(image.height * scale));
        canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.drawImage(bitmap, 0, 0, width, height);
        const encoded = new Uint8Array(
          await (
            await canvas.convertToBlob({ type: 'image/jpeg', quality })
          ).arrayBuffer(),
        );
        if (encoded.byteLength >= image.stream.getContents().byteLength)
          continue;
        const dict = image.stream.dict.clone(pdf.context);
        dict.set(PDFName.of('Width'), PDFNumber.of(width));
        dict.set(PDFName.of('Height'), PDFNumber.of(height));
        pdf.context.assign(image.ref, PDFRawStream.of(dict, encoded));
        changed++;
      } catch {
        failed.add(image.ref.toString());
        pdf.context.assign(image.ref, image.stream);
      } finally {
        bitmap?.close();
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    }
    if (!changed) continue;
    const bytes = new Uint8Array(await pdf.save({ useObjectStreams: true }));
    if (bytes.byteLength < best.byteLength) {
      best = bytes;
      optimizedImages = changed;
    }
    if (best.byteLength <= request.targetBytes) break;
  }
  return result();
}
