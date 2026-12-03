import type { InspectionResult } from '../../workers/inspect.worker';

export function inspectFile(
  file: File,
  signal: AbortSignal,
): Promise<InspectionResult> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve({ pages: null, error: 'Checking cancelled.' });
      return;
    }
    let task: Worker | undefined;
    const finish = (result: InspectionResult) => {
      task?.terminate();
      signal.removeEventListener('abort', cancel);
      resolve(result);
    };
    const cancel = () => finish({ pages: null, error: 'Checking cancelled.' });
    try {
      task = new Worker(
        new URL('../../workers/inspect.worker.ts', import.meta.url),
        { type: 'module' },
      );
      signal.addEventListener('abort', cancel, { once: true });
      task.onmessage = (event: MessageEvent<InspectionResult>) =>
        finish(event.data);
      task.onerror = (event) => {
        event.preventDefault();
        finish({
          pages: null,
          error: 'Could not check this PDF. Try a smaller file.',
        });
      };
      task.postMessage(file);
    } catch {
      finish({ pages: null, error: 'Could not start PDF validation.' });
    }
  });
}
