import { useEffect, useRef, useState } from 'react';
import { chooseSave, hasSavePicker } from '../files/saveFile';
import { useProcessingGuard } from './ProcessingProvider';
import { Skeleton } from './Skeleton';
export function DownloadLink({
  url,
  name,
  label,
  blob,
  onSaved,
}: {
  url: string;
  name: string;
  label?: string;
  blob: Blob;
  onSaved?: () => void;
}) {
  const guard = useProcessingGuard();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const job = useRef<{
    controller: AbortController;
    release: () => void;
  } | null>(null);
  useEffect(
    () => () => {
      job.current?.controller.abort();
      job.current?.release();
      job.current = null;
    },
    [],
  );
  async function save() {
    const release = guard.tryStart();
    if (!release) return;
    const current = { controller: new AbortController(), release };
    job.current = current;
    setBusy(true);
    setError('');
    try {
      const target = await chooseSave(name);
      if (!target) return;
      current.controller.signal.throwIfAborted();
      const outcome = await target.write(blob, url, current.controller.signal);
      if (outcome === 'saved' && !current.controller.signal.aborted) {
        setSaved(true);
        onSaved?.();
      }
    } catch (reason) {
      if (!current.controller.signal.aborted)
        setError(
          reason instanceof Error
            ? reason.message
            : 'Could not save this file.',
        );
    } finally {
      release();
      if (job.current === current) {
        job.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="download-item">
      {saved ? (
        <span role="status" className="save-complete">
          Saved
        </span>
      ) : (
        <a
          className="download-button"
          style={{ display: busy ? 'none' : undefined }}
          href={url}
          download={name}
          aria-disabled={guard.busy}
          onClick={(event) => {
            if (guard.isBusy()) {
              event.preventDefault();
              return;
            }
            if (hasSavePicker()) {
              event.preventDefault();
              void save();
            }
          }}
        >
          {label ?? `Download ${name}`}
        </a>
      )}
      {busy && <Skeleton label="Saving file" count={1} />}{' '}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
