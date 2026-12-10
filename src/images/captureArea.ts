import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { AreaOverlay, AreaPoint, TextOverlay } from '../pdf/pagePlan';
import { paintText } from './paintText';
import { paintAreas } from './paintAreas';
import { ensureEditorFont } from '../fonts/editorFont';

// PDFs use 150 DPI; imported images keep one source pixel per PDF point.
export async function renderSelectionSource(
  document: PDFDocumentProxy,
  index: number,
  rotation: number,
  texts: TextOverlay[],
  areas: AreaOverlay[],
  signal: AbortSignal,
  redaction?: AreaOverlay,
  nativeImage = false,
) {
  const page = await document.getPage(index + 1);
  if (signal.aborted) {
    page.cleanup();
    signal.throwIfAborted();
  }
  const viewport = page.getViewport({
    scale: nativeImage ? 1 : 150 / 72,
    rotation: (page.rotate + rotation) % 360,
  });
  const canvas = globalThis.document.createElement('canvas');
  if (Math.ceil(viewport.width) * Math.ceil(viewport.height) > 20_000_000) {
    page.cleanup();
    throw new Error(
      nativeImage
        ? 'This image exceeds the 20 megapixel selection limit.'
        : 'This page exceeds the 20 megapixel selection limit at 150 DPI.',
    );
  }
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext('2d')!;
  const task = redaction
    ? undefined
    : page.render({
        canvas,
        canvasContext: context,
        viewport,
        background: '#ffffff',
      });
  const abort = () => task?.cancel();
  signal.addEventListener('abort', abort, { once: true });
  try {
    await task?.promise;
    if (texts.some((text) => text.text)) await ensureEditorFont();
    const t = viewport.transform;
    context.save();
    context.transform(t[0], t[1], t[2], t[3], t[4], t[5]);
    if (redaction) await paintAreas(context, [redaction]);
    paintText(context, texts);
    await paintAreas(context, areas);
    context.restore();
    signal.throwIfAborted();
    return canvas;
  } catch (error) {
    canvas.width = 0;
    canvas.height = 0;
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    page.cleanup();
  }
}

export async function captureArea(
  source: HTMLCanvasElement,
  points: AreaPoint[],
  color: string,
  viewport: ReturnType<import('pdfjs-dist').PDFPageProxy['getViewport']>,
): Promise<AreaOverlay> {
  const left = Math.min(...points.map((p) => p.x)),
    top = Math.min(...points.map((p) => p.y));
  const width = Math.max(...points.map((p) => p.x)) - left,
    height = Math.max(...points.map((p) => p.y)) - top;
  if (width < 2 || height < 2)
    throw new Error('Draw a selection at least 2 points wide and high.');
  const canvas = globalThis.document.createElement('canvas');
  const scaleX = source.width / viewport.width;
  const scaleY = source.height / viewport.height;
  canvas.width = Math.ceil(width * scaleX);
  canvas.height = Math.ceil(height * scaleY);
  try {
    const context = canvas.getContext('2d')!;
    context.scale(canvas.width / width, canvas.height / height);
    context.beginPath();
    points.forEach((p, i) =>
      i
        ? context.lineTo(p.x - left, p.y - top)
        : context.moveTo(p.x - left, p.y - top),
    );
    context.closePath();
    context.clip();
    context.drawImage(
      source,
      left * scaleX,
      top * scaleY,
      width * scaleX,
      height * scaleY,
      0,
      0,
      width,
      height,
    );
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new Error('Could not capture the selection.')),
        'image/png',
      ),
    );
    const [x, y] = viewport.convertToPdfPoint(left, top + height);
    return {
      id: crypto.randomUUID(),
      image,
      color,
      x,
      y,
      width,
      height,
      rotation: viewport.rotation,
      points: points.map((p) => {
        const [x, y] = viewport.convertToPdfPoint(p.x, p.y);
        return { x, y };
      }),
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
