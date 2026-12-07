import { useProcessingGuard } from '../../shared/ProcessingProvider';
import { useEffect, useRef, useState } from 'react';
import type { MergeRequest, MergeResponse } from '../../workers/merge.types';
import { getEditorFontBytes } from '../../fonts/editorFont';

export function useMerge() {
  const guard = useProcessingGuard();
  const jobRelease = useRef<(() => void) | null>(null);
  const worker = useRef<Worker | null>(null);
  const url = useRef<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [download, setDownload] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    jobRelease.current?.();
    jobRelease.current = null;
    worker.current?.terminate();
    worker.current = null;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setDownload(null);
    setBlob(null);
    setMerging(false);
    setError(null);
  }

  useEffect(
    () => () => {
      jobRelease.current?.();
      worker.current?.terminate();
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );

  function merge(
    documents: MergeRequest['documents'],
    plan: MergeRequest['plan'],
  ) {
    const release = guard.tryStart();
    if (!release) return;
    reset();
    jobRelease.current = release;
    setMerging(true);
    try {
      const task = new Worker(
        new URL('../../workers/merge.worker.ts', import.meta.url),
        { type: 'module' },
      );
      worker.current = task;
      task.onmessage = (event: MessageEvent<MergeResponse>) => {
        if (worker.current !== task) return;
        try {
          if (event.data.ok) {
            const result = new Blob([event.data.bytes], {
              type: 'application/pdf',
            });
            url.current = URL.createObjectURL(result);
            setBlob(result);
            setDownload(url.current);
          } else setError(event.data.message);
        } catch {
          setError(
            'Could not prepare the download. Try fewer or smaller files.',
          );
        } finally {
          task.terminate();
          worker.current = null;
          jobRelease.current?.();
          jobRelease.current = null;
          setMerging(false);
        }
      };
      task.onerror = (event) => {
        event.preventDefault();
        if (worker.current !== task) return;
        reset();
        setError(
          'Processing stopped unexpectedly. Try fewer or smaller files.',
        );
      };
      const request: MergeRequest = {
        documents,
        plan,
        action: 'merge',
        selected: [],
      };
      void (async () => {
        try {
          if (
            Object.values(plan.edits).some((edits) =>
              Object.values(edits.texts ?? {}).some((texts) =>
                texts.some((text) => text.text),
              ),
            )
          )
            request.fontBytes = await getEditorFontBytes();
          if (worker.current === task) task.postMessage(request);
        } catch {
          if (worker.current === task) {
            reset();
            setError('Could not load the local text font.');
          }
        }
      })();
    } catch {
      reset();
      setError('Could not start PDF processing in this browser.');
    }
  }

  return { merge, reset, merging, download, error, blob };
}
