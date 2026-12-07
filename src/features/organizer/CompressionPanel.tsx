import { useEffect, useRef, useState } from 'react';
import type {
  PageReference,
  WorkspaceDocument,
  WorkspacePlan,
} from '../../pdf/workspacePlan';
import { visiblePages } from '../../pdf/workspacePlan';
import type {
  CompressionRequest,
  CompressionResult,
} from '../../pdf/compression';
import type { CompressionResponse } from '../../workers/compress.worker';
import { getEditorFontBytes } from '../../fonts/editorFont';
import { useProcessingGuard } from '../../shared/ProcessingProvider';
import { Skeleton } from '../../shared/Skeleton';
import { DownloadLink } from '../../shared/DownloadLink';
import { formatFileSize } from '../../shared/formatFileSize';
type Props = {
  documents: WorkspaceDocument[];
  plan: WorkspacePlan;
  selected: PageReference[];
  documentId: string;
};
type Result = Omit<CompressionResult, 'bytes'> & {
  url: string;
  blob: Blob;
  size: number;
};
export function CompressionPanel({
  documents,
  plan,
  selected,
  documentId,
}: Props) {
  const guard = useProcessingGuard();
  const [target, setTarget] = useState(''),
    [unit, setUnit] = useState<'mb' | 'kb'>('mb'),
    [scope, setScope] = useState<'visible' | 'selected'>('visible');
  const [working, setWorking] = useState(false),
    [error, setError] = useState(''),
    [progress, setProgress] = useState(''),
    [result, setResult] = useState<Result | null>(null);
  const job = useRef<{
      controller: AbortController;
      worker?: Worker;
      release: () => void;
    } | null>(null),
    urls = useRef<string[]>([]);
  const revision = JSON.stringify(plan),
    selectionKey = JSON.stringify(selected);
  function release() {
    const current = job.current;
    job.current = null;
    current?.controller.abort();
    current?.worker?.terminate();
    current?.release();
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current = [];
  }
  function reset() {
    release();
    setResult(null);
    setWorking(false);
    setProgress('');
    setError('');
  }
  useEffect(() => {
    reset();
    return release;
  }, [documents, revision, selectionKey, documentId, scope, target, unit]);
  async function compress() {
    const targetBytes = Math.round(
      Number(target) * (unit === 'mb' ? 1_000_000 : 1000),
    );
    if (
      !target.trim() ||
      !Number.isSafeInteger(targetBytes) ||
      targetBytes < 1
    ) {
      setError('Enter a target size greater than zero.');
      return;
    }
    if (scope === 'selected' && !selected.length) {
      setError('Select at least one page to compress.');
      return;
    }
    const finish = guard.tryStart();
    if (!finish) return;
    reset();
    const current = {
      controller: new AbortController(),
      release: finish,
      worker: undefined as Worker | undefined,
    };
    job.current = current;
    setWorking(true);
    setProgress('Preparing PDF');
    try {
      const request: CompressionRequest = {
        documents,
        plan,
        selected,
        documentId,
        scope,
        targetBytes,
      };
      if (
        Object.values(plan.edits).some((edit) =>
          Object.values(edit.texts ?? {}).some((texts) =>
            texts.some((text) => text.text),
          ),
        )
      )
        request.fontBytes = await getEditorFontBytes();
      current.controller.signal.throwIfAborted();
      const worker = new Worker(
        new URL('../../workers/compress.worker.ts', import.meta.url),
        { type: 'module' },
      );
      current.worker = worker;
      const done = () => {
        worker.terminate();
        finish();
        if (job.current === current) {
          job.current = null;
          setWorking(false);
        }
      };
      worker.onmessage = (event: MessageEvent<CompressionResponse>) => {
        if (job.current !== current) return;
        const response = event.data;
        if (response.type === 'progress') {
          setProgress(response.message);
          return;
        }
        try {
          if (response.type === 'error') setError(response.message);
          else {
            const { bytes, ...details } = response.result;
            const blob = new Blob([bytes], { type: 'application/pdf' }),
              url = URL.createObjectURL(blob);
            urls.current.push(url);
            setResult({ ...details, blob, url, size: bytes.byteLength });
            setProgress('');
          }
        } catch {
          setError(
            'Could not prepare the compressed download. Try fewer pages.',
          );
        } finally {
          done();
        }
      };
      worker.onerror = (event) => {
        event.preventDefault();
        if (job.current !== current) return;
        setError(
          'Compression stopped unexpectedly. Try fewer pages or another PDF.',
        );
        done();
      };
      worker.postMessage(request);
    } catch (reason) {
      finish();
      if (job.current === current) {
        job.current = null;
        setWorking(false);
        if (!current.controller.signal.aborted)
          setError(
            reason instanceof Error
              ? reason.message
              : 'Could not start compression.',
          );
      }
    }
  }
  const pages = visiblePages(plan, documentId);
  return (
    <section className="compression-actions" aria-label="PDF compression">
      <div className="compression-options">
        <label>
          Target size{' '}
          <input
            aria-label="Compression target size"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={target}
            disabled={guard.busy}
            onChange={(event) => setTarget(event.target.value)}
            aria-invalid={
              Boolean(error) && (!target.trim() || Number(target) <= 0)
            }
          />
        </label>
        <select
          aria-label="Compression size unit"
          value={unit}
          disabled={guard.busy}
          onChange={(event) => setUnit(event.target.value as 'mb' | 'kb')}
        >
          <option value="mb">MB</option>
          <option value="kb">KB</option>
        </select>
        <select
          aria-label="Pages to compress"
          value={scope}
          disabled={guard.busy}
          onChange={(event) =>
            setScope(event.target.value as 'visible' | 'selected')
          }
        >
          <option value="visible">All visible pages ({pages.length})</option>
          <option value="selected">Selected pages ({selected.length})</option>
        </select>
        {working ? (
          <button type="button" onClick={reset}>
            Cancel compression
          </button>
        ) : result ? (
          <DownloadLink
            key={result.url}
            name={result.name}
            url={result.url}
            blob={result.blob}
            label="Download compressed PDF"
          />
        ) : (
          <button
            type="button"
            className="primary-button"
            disabled={guard.busy || !pages.length}
            onClick={() => void compress()}
          >
            Compress PDF
          </button>
        )}
      </div>
      <p className="muted">
        Keeps searchable text and vector content. Supported RGB JPEG pictures
        may lose quality or resolution. Targets are best effort; pages are never
        flattened. Forms, bookmarks and signatures may change when pages are
        copied. Keep your originals.
      </p>
      {working && (
        <>
          <Skeleton label="Compressing PDF" count={2} />
          <p role="status">{progress}</p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="compression-result" role="status">
          <button
            type="button"
            onClick={reset}
            aria-label="Close compression result"
          >
            Close
          </button>
          <p>
            Before: {formatFileSize(result.inputBytes)}. After:{' '}
            {formatFileSize(result.size)}. Target:{' '}
            {formatFileSize(result.targetBytes)}.
          </p>
          <p>
            {result.targetMet
              ? 'Target met.'
              : `Target not reached. This is the smallest result found while keeping text and vector content.`}{' '}
            {result.size < result.inputBytes
              ? `Saved ${formatFileSize(result.inputBytes - result.size)} (${Math.round((1 - result.size / result.inputBytes) * 100)}%).`
              : 'No size reduction was found.'}
          </p>
          {result.skippedImages > 0 && (
            <p>
              Some pictures were left unchanged because their encoding, colour
              profile, transparency or size is not supported by this first
              compression mode.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
