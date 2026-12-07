import { useEffect, useRef, useState } from 'react';
import type { WorkspaceDocument, WorkspacePlan } from '../../pdf/workspacePlan';
import { editedSizeKey } from '../../pdf/editedSizeKey';
import { getEditorFontBytes } from '../../fonts/editorFont';
import { useProcessingGuard } from '../../shared/ProcessingProvider';
import type { WorkspaceRequest } from '../../pdf/processWorkspace';

export function usePdfSizes(documents: WorkspaceDocument[]) {
  const guard = useProcessingGuard(),
    cache = useRef(new Map<string, number | null>());
  const job = useRef<{
    controller: AbortController;
    worker?: Worker;
    release: () => void;
  } | null>(null);
  const [, refresh] = useState(0);
  function cancel() {
    const current = job.current;
    if (!current) return;
    current.controller.abort();
    current.worker?.terminate();
    current.release();
    job.current = null;
  }
  useEffect(
    () => () => {
      cancel();
      cache.current.clear();
    },
    [],
  );
  useEffect(() => {
    const ids = new Set(documents.map((document) => document.id));
    for (const key of cache.current.keys())
      if (!ids.has(JSON.parse(key)[0])) cache.current.delete(key);
  }, [documents]);
  function size(
    document: WorkspaceDocument,
    plan: WorkspacePlan,
  ): number | null | undefined {
    const key = editedSizeKey(document, plan);
    return key ? cache.current.get(key) : undefined;
  }
  function apply(
    documents: WorkspaceDocument[],
    plan: WorkspacePlan,
    commit: () => void,
  ) {
    const pending = documents
      .map((document) => ({ document, key: editedSizeKey(document, plan) }))
      .filter((item) => item.key && !cache.current.has(item.key));
    if (!pending.length) {
      if (guard.isBusy()) return Promise.resolve(false);
      commit();
      return Promise.resolve(true);
    }
    const release = guard.tryStart();
    if (!release) return Promise.resolve(false);
    const current = {
      controller: new AbortController(),
      release,
      worker: undefined as Worker | undefined,
    };
    job.current = current;
    return (async () => {
      try {
        for (const { document, key } of pending) {
          current.controller.signal.throwIfAborted();
          try {
            const order = plan.order.filter(
              (page) => page.documentId === document.id,
            );
            const request: WorkspaceRequest = {
              documents: [document],
              plan: {
                order,
                edits: { [document.id]: plan.edits[document.id] },
              },
              action: 'edited',
              selected: [],
            };
            if (
              Object.values(plan.edits[document.id]?.texts ?? {}).some(
                (texts) => texts.some((text) => text.text),
              )
            )
              request.fontBytes = await getEditorFontBytes();
            current.controller.signal.throwIfAborted();
            const bytes = await new Promise<number>((resolve, reject) => {
              const worker = new Worker(
                new URL('../../workers/size.worker.ts', import.meta.url),
                { type: 'module' },
              );
              current.worker = worker;
              const abort = () => {
                worker.terminate();
                reject(new DOMException('Cancelled', 'AbortError'));
              };
              current.controller.signal.addEventListener('abort', abort, {
                once: true,
              });
              const finish = () => {
                worker.terminate();
                current.controller.signal.removeEventListener('abort', abort);
                if (current.worker === worker) current.worker = undefined;
              };
              worker.onmessage = (
                event: MessageEvent<{ ok: boolean; size?: number }>,
              ) => {
                finish();
                if (event.data.ok && typeof event.data.size === 'number')
                  resolve(event.data.size);
                else reject(new Error('Size unavailable'));
              };
              worker.onerror = (event) => {
                event.preventDefault();
                finish();
                reject(new Error('Size unavailable'));
              };
              worker.postMessage(request);
            });
            cache.current.set(key!, bytes);
          } catch {
            if (current.controller.signal.aborted)
              throw new DOMException('Cancelled', 'AbortError');
            cache.current.set(key!, null);
          }
        }
        current.controller.signal.throwIfAborted();
        while (cache.current.size > Math.max(101, documents.length * 101))
          cache.current.delete(cache.current.keys().next().value!);
        refresh((value) => value + 1);
        commit();
        return true;
      } catch {
        return false;
        /* Cancellation leaves the workspace untouched. */
      } finally {
        current.worker?.terminate();
        release();
        if (job.current === current) job.current = null;
      }
    })();
  }
  function clear() {
    cancel();
    cache.current.clear();
    refresh((value) => value + 1);
  }
  return { apply, size, cancel, clear };
}
