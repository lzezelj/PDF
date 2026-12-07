import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist';
export type PreparedPreview = {
  pdf?: PDFDocumentProxy;
  task?: PDFDocumentLoadingTask;
  thumbnails: Map<number, HTMLCanvasElement>;
  ready: Promise<void>;
};
export function createPreparedPreviews() {
  const records = new Map<File, PreparedPreview>();
  function remove(file: File) {
    const item = records.get(file);
    if (!item) return;
    records.delete(file);
    void item.task?.destroy().catch(() => {});
    for (const canvas of item.thumbnails.values()) {
      canvas.width = 0;
      canvas.height = 0;
    }
    item.thumbnails.clear();
  }
  async function prepare(file: File, count: number, signal: AbortSignal) {
    const existing = records.get(file);
    if (existing) {
      await existing.ready;
      signal.throwIfAborted();
      return existing;
    }
    const item: PreparedPreview = {
      thumbnails: new Map(),
      ready: Promise.resolve(),
    };
    records.set(file, item);
    const cancel = () => {
      if (records.get(file) === item) remove(file);
    };
    signal.addEventListener('abort', cancel, { once: true });
    item.ready = (async () => {
      try {
        signal.throwIfAborted();
        const { loadPreview } = await import('./preview');
        signal.throwIfAborted();
        const data = await file.arrayBuffer();
        signal.throwIfAborted();
        item.task = loadPreview(data);
        item.pdf = await item.task.promise;
        for (
          let index = 0;
          index < Math.min(count, item.pdf.numPages);
          index++
        ) {
          signal.throwIfAborted();
          const page = await item.pdf.getPage(index + 1);
          const initial = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({
            scale: 280 / Math.max(initial.width, initial.height),
          });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const render = page.render({ canvas, viewport });
          const abort = () => render.cancel();
          signal.addEventListener('abort', abort, { once: true });
          try {
            await render.promise;
            signal.throwIfAborted();
            item.thumbnails.set(index, canvas);
          } finally {
            signal.removeEventListener('abort', abort);
            if (!item.thumbnails.has(index)) {
              canvas.width = 0;
              canvas.height = 0;
            }
            page.cleanup();
          }
        }
        signal.throwIfAborted();
      } catch (error) {
        cancel();
        if (signal.aborted) signal.throwIfAborted();
        throw new Error(
          'Could not prepare page previews for this file. Try another PDF or image.',
          { cause: error },
        );
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    })();
    await item.ready;
    return item;
  }
  return {
    records,
    prepare,
    retain(files: File[]) {
      const keep = new Set(files);
      for (const file of records.keys()) if (!keep.has(file)) remove(file);
    },
    clear() {
      for (const file of records.keys()) remove(file);
    },
  };
}
export type PreparedPreviews = ReturnType<typeof createPreparedPreviews>;
