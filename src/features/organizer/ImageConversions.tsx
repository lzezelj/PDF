import { outputFilename } from '../../files/documentName';
import { DownloadLink } from '../../shared/DownloadLink';
import { useProcessingGuard } from '../../shared/ProcessingProvider';
import { useEffect, useRef, useState } from 'react';
import type {
  PageReference,
  WorkspaceDocument,
  WorkspacePlan,
} from '../../pdf/workspacePlan';

type Props = {
  documents: WorkspaceDocument[];
  selected: PageReference[];
  plan: WorkspacePlan;
  disabled: boolean;
};
export function ImageConversions({
  documents,
  selected,
  plan,
  disabled,
}: Props) {
  const guard = useProcessingGuard();
  const [format, setFormat] = useState<'png' | 'jpg'>('png');
  const [outputName, setOutputName] = useState('');
  const [background, setBackground] = useState('#ffffff');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [downloads, setDownloads] = useState<{ name: string; url: string }[]>(
    [],
  );
  const resources = useRef<{
    controller: AbortController | null;
    urls: string[];
    release?: () => void;
  }>({ controller: null, urls: [] });
  const selectionKey = JSON.stringify(selected);
  const revision = JSON.stringify(plan);
  const relevant = selected.length
    ? documents.filter(({ id }) =>
        selected.some((page) => page.documentId === id),
      )
    : documents;
  const formats = (['png', 'jpg'] as const).filter((target) =>
    relevant.some((document) => (document.kind ?? 'pdf') !== target),
  );
  const target = formats.includes(format) ? format : (formats[0] ?? 'png');
  function release() {
    resources.current.release?.();
    resources.current.release = undefined;
    resources.current.controller?.abort();
    resources.current.controller = null;
    resources.current.urls.forEach((url) => URL.revokeObjectURL(url));
    resources.current.urls = [];
  }
  function reset() {
    release();
    setWorking(false);
    setDownloads([]);
    setError('');
  }
  useEffect(() => {
    reset();
    return release;
  }, [documents, revision, selectionKey, target, background]);
  async function generate() {
    const finish = guard.tryStart();
    if (!finish) return;
    reset();
    resources.current.release = finish;
    const controller = new AbortController();
    resources.current.controller = controller;
    setWorking(true);
    try {
      const { convertPages } = await import('../../images/convertPages');
      controller.signal.throwIfAborted();
      const outputs = await convertPages(
        documents,
        selected,
        plan,
        target,
        background,
        controller.signal,
      );
      controller.signal.throwIfAborted();
      const results = outputs.map(({ name: originalName, bytes }, index) => {
        const name = outputFilename(
          originalName,
          outputName,
          target,
          outputs.length > 1 ? `page-${index + 1}` : undefined,
        );
        const url = URL.createObjectURL(
          new Blob([bytes], {
            type: target === 'jpg' ? 'image/jpeg' : 'image/png',
          }),
        );
        resources.current.urls.push(url);
        return { name, url };
      });
      setDownloads(results);
    } catch (reason) {
      if (!controller.signal.aborted) {
        reset();
        setError(
          reason instanceof Error
            ? reason.message
            : 'Conversion failed. Try fewer or smaller pages.',
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        resources.current.controller = null;
        resources.current.release?.();
        resources.current.release = undefined;
        setWorking(false);
      }
    }
  }
  return (
    <section className="export-card" aria-label="Image conversion">
      <h3>Export images</h3>
      <label htmlFor="image-format">Image format</label>
      <select
        id="image-format"
        value={target}
        disabled={disabled || working}
        onChange={(event) => setFormat(event.target.value as 'png' | 'jpg')}
      >
        {formats.map((value) => (
          <option key={value} value={value}>
            {value.toUpperCase()}
          </option>
        ))}
      </select>
      {target === 'jpg' && (
        <label>
          JPG background colour{' '}
          <input
            aria-label="JPG background colour"
            type="color"
            value={background}
            disabled={working || disabled}
            onChange={(event) => setBackground(event.target.value)}
          />
        </label>
      )}
      <p className="muted">
        One image per selected page, in workspace order. PDF pages use 150 DPI;
        images keep their pixel dimensions. JPG uses 92% quality and replaces
        transparency with your chosen background. Review the previews before
        downloading.
      </p>
      <label className="output-name">
        Image download name
        <input
          aria-label="Image download name"
          value={outputName}
          placeholder="Automatic filename"
          maxLength={160}
          disabled={disabled || working}
          onChange={(event) => {
            reset();
            setOutputName(event.target.value);
          }}
        />
      </label>
      <button
        type="button"
        disabled={disabled || working || !selected.length}
        className="primary-button"
        onClick={() => void generate()}
      >
        Generate {target.toUpperCase()} images
      </button>
      {working && (
        <button type="button" onClick={reset}>
          Cancel image conversion
        </button>
      )}
      <p role="status">
        {working
          ? 'Converting locally...'
          : downloads.length
            ? `${downloads.length} image downloads ready.`
            : ''}
      </p>
      {error && <p role="alert">{error}</p>}
      <ul className="image-downloads">
        {downloads.map(({ name, url }) => (
          <li key={url}>
            <img src={url} alt={`Converted preview: ${name}`} />
            <DownloadLink key={url} url={url} name={name} />
          </li>
        ))}
      </ul>
    </section>
  );
}
