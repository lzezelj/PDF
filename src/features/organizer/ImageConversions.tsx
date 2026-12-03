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
  const [format, setFormat] = useState<'png' | 'jpg'>('png');
  const [background, setBackground] = useState('#ffffff');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [downloads, setDownloads] = useState<{ name: string; url: string }[]>(
    [],
  );
  const resources = useRef<{
    controller: AbortController | null;
    urls: string[];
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
    reset();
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
      const results = outputs.map(({ name, bytes }) => {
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
        release();
        setError(
          reason instanceof Error
            ? reason.message
            : 'Conversion failed. Try fewer or smaller pages.',
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        resources.current.controller = null;
        setWorking(false);
      }
    }
  }
  return (
    <section aria-label="Image conversion">
      <h3>Convert selected pages to images</h3>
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
      <button
        type="button"
        disabled={disabled || working || !selected.length}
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
            <a href={url} download={name}>
              Download {name}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
