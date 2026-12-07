import type { EditorFontBytes } from '../fonts/fontTypes';
import type { AreaOverlay, AreaPoint, TextOverlay } from '../pdf/pagePlan';
import { getEditorFontBytes } from '../fonts/editorFont';
export type ImageRequest =
  | { action: 'import'; file: File }
  | {
      action: 'redact';
      bitmap: ImageBitmap;
      points: AreaPoint[];
      color: string;
    }
  | {
      action: 'encode';
      file?: File;
      bitmap?: ImageBitmap;
      format: 'png' | 'jpg';
      rotation: number;
      background: string;
      texts?: TextOverlay[];
      areas?: AreaOverlay[];
      redaction?: AreaOverlay;
      fontBytes?: EditorFontBytes;
    };
export type ImageResponse =
  { ok: true; bytes: ArrayBuffer } | { ok: false; error: string };

export async function imageTask(
  request: ImageRequest,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  if (request.action === 'encode' && request.texts?.some((text) => text.text)) {
    request = { ...request, fontBytes: await getEditorFontBytes() };
    signal.throwIfAborted();
  }
  return new Promise((resolve, reject) => {
    let task: Worker | undefined;
    const cleanup = () => {
      task?.terminate();
      signal.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      cleanup();
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    if (signal.aborted) {
      request.action !== 'import' && request.bitmap?.close();
      cancel();
      return;
    }
    try {
      task = new Worker(
        new URL('../workers/image.worker.ts', import.meta.url),
        { type: 'module' },
      );
      signal.addEventListener('abort', cancel, { once: true });
      task.onmessage = (event: MessageEvent<ImageResponse>) => {
        cleanup();
        if (event.data.ok) resolve(event.data.bytes);
        else reject(new Error(event.data.error));
      };
      task.onerror = (event) => {
        event.preventDefault();
        cleanup();
        reject(new Error('Image processing failed. Try a smaller image.'));
      };
      const transfer =
        request.action !== 'import' && request.bitmap ? [request.bitmap] : [];
      task.postMessage(request, transfer);
    } catch {
      if (request.action !== 'import') request.bitmap?.close();
      cleanup();
      reject(new Error('Could not start image processing in this browser.'));
    }
  });
}
