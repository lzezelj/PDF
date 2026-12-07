import { documentStem } from '../files/documentName';
import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist';
import type {
  PageReference,
  WorkspaceDocument,
  WorkspacePlan,
} from '../pdf/workspacePlan';
import { loadPreview } from '../pdf/preview';
import { imageTask } from './imageTask';
import { paintAreas } from './paintAreas';
import { paintText } from './paintText';
import { ensureEditorFont } from '../fonts/editorFont';

export type ImageOutput = { name: string; bytes: ArrayBuffer };
export async function convertPages(
  documents: WorkspaceDocument[],
  pages: PageReference[],
  plan: WorkspacePlan,
  format: 'png' | 'jpg',
  background: string,
  signal: AbortSignal,
): Promise<ImageOutput[]> {
  const outputs: ImageOutput[] = [];
  const loaded = new Map<string, PDFDocumentProxy>();
  const tasks: PDFDocumentLoadingTask[] = [];
  const abort = () =>
    tasks.forEach((task) => {
      void task.destroy().catch(() => {});
    });
  signal.addEventListener('abort', abort, { once: true });
  try {
    for (const reference of pages) {
      signal.throwIfAborted();
      const document = documents.find(({ id }) => id === reference.documentId);
      if (!document)
        throw new Error('The selected file is no longer available.');
      const rotation = plan.edits[document.id]?.rotations[reference.index] ?? 0;
      const redaction = plan.edits[document.id]?.redactions?.[reference.index];
      let bytes: ArrayBuffer;
      if (document.source && document.kind !== 'pdf') {
        bytes = await imageTask(
          {
            action: 'encode',
            file: document.source,
            format,
            rotation,
            background,
            redaction,
            areas: plan.edits[document.id]?.areas?.[reference.index],
            texts: plan.edits[document.id]?.texts?.[reference.index],
          },
          signal,
        );
      } else {
        let pdf = loaded.get(document.id);
        if (!pdf) {
          const data = await document.file.arrayBuffer();
          signal.throwIfAborted();
          const task = loadPreview(data);
          tasks.push(task);
          pdf = await task.promise;
          loaded.set(document.id, pdf);
        }
        const page = await pdf.getPage(reference.index + 1);
        const viewport = page.getViewport({
          scale: 150 / 72,
          rotation: (page.rotate + rotation) % 360,
        });
        const width = Math.ceil(viewport.width),
          height = Math.ceil(viewport.height);
        if (width * height > 20_000_000)
          throw new Error(
            'This PDF page exceeds the 20 megapixel export limit at 150 DPI.',
          );
        const canvas = globalThis.document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not create an image preview.');
        const paperBackground = format === 'jpg' ? background : '#ffffff';
        context.fillStyle = paperBackground;
        context.fillRect(0, 0, width, height);
        const render = redaction
          ? undefined
          : page.render({
              canvas,
              canvasContext: context,
              viewport,
              background: paperBackground,
            });
        const cancel = () => render?.cancel();
        signal.addEventListener('abort', cancel, { once: true });
        try {
          await render?.promise;
          if (
            plan.edits[document.id]?.texts?.[reference.index]?.some(
              (text) => text.text,
            )
          )
            await ensureEditorFont();
          const t = viewport.transform;
          context.save();
          context.transform(t[0], t[1], t[2], t[3], t[4], t[5]);
          if (redaction) await paintAreas(context, [redaction]);
          paintText(
            context,
            plan.edits[document.id]?.texts?.[reference.index] ?? [],
          );
          await paintAreas(
            context,
            plan.edits[document.id]?.areas?.[reference.index] ?? [],
          );
          context.restore();
          signal.throwIfAborted();
          const bitmap = await createImageBitmap(canvas);
          bytes = await imageTask(
            { action: 'encode', bitmap, format, rotation: 0, background },
            signal,
          );
        } finally {
          signal.removeEventListener('abort', cancel);
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
        }
      }
      signal.throwIfAborted();
      const stem = documentStem(document);
      const pageNumber =
        document.pageNumbers?.[reference.index] ??
        (document.firstPageNumber ?? 1) + reference.index;
      outputs.push({ name: `${stem}-page-${pageNumber}.${format}`, bytes });
    }
    return outputs;
  } finally {
    signal.removeEventListener('abort', abort);
    await Promise.allSettled(tasks.map((task) => task.destroy()));
  }
}
