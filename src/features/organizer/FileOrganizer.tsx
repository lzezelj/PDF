import { AreaClipboard } from './AreaClipboard';
import type { AreaOverlay } from '../../pdf/pagePlan';
import { useEffect, useRef, useState } from 'react';
import { detectFileType } from '../../files/fileType';
import { imageTask } from '../../images/imageTask';
import type { WorkspaceDocument } from '../../pdf/workspacePlan';
import { useMerge } from './useMerge';
import { inspectFile } from './inspectFile';
import { SplitPanel } from './SplitPanel';
import {
  emptyWorkspace,
  reconcileWorkspace,
  reconcileWorkspaceHistory,
} from '../../pdf/workspacePlan';
import { formatFileSize } from '../../shared/formatFileSize';
import {
  commitHistory,
  createHistory,
  undoHistory,
  redoHistory,
} from '../../shared/history';

type SelectedDocument = WorkspaceDocument;
type FileIssue = { id: string; name: string; message: string };

export function FileOrganizer() {
  const clipboard = useRef<AreaOverlay | null>(null);
  const previousDocuments = useRef<string[]>([]);
  const [documents, setDocuments] = useState<SelectedDocument[]>([]);
  const [history, setHistory] = useState(() => createHistory(emptyWorkspace));
  const plan = reconcileWorkspace(history.present, documents);
  const edits = plan.edits;
  useEffect(() => {
    if (
      previousDocuments.current.some(
        (id) => !documents.some((document) => document.id === id),
      )
    )
      clipboard.current = null;
    previousDocuments.current = documents.map((document) => document.id);
  }, [documents]);
  useEffect(() => {
    setHistory((previous) =>
      documents.length
        ? reconcileWorkspaceHistory(previous, documents)
        : createHistory(emptyWorkspace),
    );
  }, [documents]);
  const [issues, setIssues] = useState<FileIssue[]>([]);
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState('No documents selected.');
  const busy = useRef(false);
  const generation = useRef(0);
  const nextPageNumber = useRef(1);
  const input = useRef<HTMLInputElement>(null);
  const inspection = useRef<AbortController | null>(null);
  useEffect(() => () => inspection.current?.abort(), []);
  const { merge, reset, merging, download, error } = useMerge();

  async function addFiles(files: File[]) {
    if (busy.current || merging || files.length === 0) return;
    reset();
    busy.current = true;
    setChecking(true);
    setIssues([]);
    setStatus('Checking files locally…');
    const currentGeneration = generation.current;
    const accepted: SelectedDocument[] = [];
    const rejected: FileIssue[] = [];
    const controller = new AbortController();
    inspection.current = controller;

    for (const file of files) {
      const id = crypto.randomUUID();
      try {
        const kind = await detectFileType(file);
        controller.signal.throwIfAborted();
        if (kind === 'pdf') {
          const result = await inspectFile(file, controller.signal);
          if (result.error || !result.pages)
            throw new Error(result.error ?? 'This PDF is unreadable.');
          accepted.push({ id, file, pages: result.pages, kind });
        } else {
          const bytes = await imageTask(
            { action: 'import', file },
            controller.signal,
          );
          const workingFile = new File([bytes], file.name, {
            type: 'application/pdf',
          });
          accepted.push({
            id,
            file: workingFile,
            source: file,
            kind,
            pages: 1,
          });
        }
      } catch (reason) {
        if (!controller.signal.aborted)
          rejected.push({
            id,
            name: file.name,
            message:
              reason instanceof Error
                ? reason.message
                : 'This file could not be read. Try selecting it again.',
          });
      }
      if (currentGeneration !== generation.current) break;
      // Report each failure as soon as its check finishes.
      setIssues([...rejected]);
    }

    if (currentGeneration === generation.current) {
      const numbered = accepted.map((document) => {
        const firstPageNumber = nextPageNumber.current;
        nextPageNumber.current += document.pages;
        return { ...document, firstPageNumber };
      });
      setDocuments((previous) => [...previous, ...numbered]);
      setIssues(rejected);
      setStatus(`${accepted.length} added. ${rejected.length} rejected.`);
    }
    busy.current = false;
    setChecking(false);
  }

  function clearAll() {
    clipboard.current = null;
    inspection.current?.abort();
    reset();
    generation.current += 1;
    nextPageNumber.current = 1;
    setDocuments([]);
    setHistory(createHistory(emptyWorkspace));
    setIssues([]);
    setStatus('All documents cleared.');
    if (input.current) input.current.value = '';
  }

  return (
    <AreaClipboard.Provider value={clipboard}>
      <section
        aria-labelledby="documents-heading"
        aria-busy={checking || merging}
      >
        <h2 id="documents-heading">Your documents</h2>
        <div
          className="file-drop"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void addFiles(Array.from(event.dataTransfer.files));
          }}
        >
          <p>
            Drop PDF, JPG or PNG files here, or choose them from your device.
          </p>
          <label htmlFor="pdf-files">Choose files</label>
          <input
            ref={input}
            id="pdf-files"
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            multiple
            disabled={checking || merging}
            aria-describedby="validation-note"
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              void addFiles(files);
            }}
          />
        </div>
        <p
          id="validation-note"
          className="muted"
          hidden={!documents.length && !checking}
        >
          Files stay in memory. PDFs are parsed and images are decoded locally
          before being added. Encrypted or unreadable files are rejected. Images
          are limited to 20 megapixels. Parsing cannot guarantee that every PDF
          feature will be preserved.
        </p>
        {(checking || documents.length > 0 || issues.length > 0) && (
          <p role="status">{status}</p>
        )}
        {issues.length > 0 && (
          <div role="alert">
            <h3>Files that could not be added</h3>
            <ul>
              {issues.map((issue) => (
                <li key={issue.id}>
                  <strong>{issue.name}</strong>: {issue.message}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setIssues([])}>
              Dismiss errors
            </button>
          </div>
        )}
        {(documents.length > 0 || checking) && (
          <>
            <div className="list-heading">
              <h3>Selected documents ({documents.length})</h3>
              <button
                type="button"
                onClick={clearAll}
                disabled={
                  documents.length === 0 && issues.length === 0 && !checking
                }
              >
                Clear all
              </button>
            </div>
            {documents.length === 0 ? (
              <p>Your document list is empty.</p>
            ) : (
              <ol className="document-list">
                {documents.map(({ id, file, source, kind, pages }) => (
                  <li key={id}>
                    <div className="document-info">
                      <strong>{file.name}</strong>
                      <span className="muted">
                        {(kind ?? 'pdf').toUpperCase()} ·{' '}
                        {formatFileSize((source ?? file).size)} ·{' '}
                        {pages - (edits[id]?.deleted.length ?? 0)} pages
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={merging}
                      aria-label={`Remove ${file.name}`}
                      onClick={() => {
                        reset();
                        setDocuments((previous) =>
                          previous.filter((item) => item.id !== id),
                        );
                        setStatus(`Removed ${file.name}.`);
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {documents.length >= 2 && (
              <>
                <p id="merge-note" className="muted">
                  Merge uses the combined workspace order. Forms, bookmarks, and
                  digital signatures may not survive page copying. Keep your
                  originals and check the result.
                </p>
                <button
                  type="button"
                  disabled={checking || merging || documents.length < 2}
                  aria-describedby="merge-note"
                  onClick={() => merge(documents, plan)}
                >
                  {documents.some(
                    (document) =>
                      document.kind === 'jpg' || document.kind === 'png',
                  )
                    ? 'Combine files into PDF'
                    : 'Merge PDFs'}
                </button>
                <p role="status">
                  {merging
                    ? 'Merging locally… Use Clear all to cancel.'
                    : download
                      ? 'Your merged PDF is ready.'
                      : ''}
                </p>
                {error && <p role="alert">{error}</p>}
                {download && (
                  <a href={download} download="merged.pdf">
                    Download merged PDF
                  </a>
                )}
              </>
            )}
            <SplitPanel
              documents={documents}
              disabled={checking || merging}
              plan={plan}
              canUndo={Boolean(history.past.length)}
              canRedo={Boolean(history.future.length)}
              onUndo={() => {
                reset();
                setHistory((previous) => undoHistory(previous));
              }}
              onRedo={() => {
                reset();
                setHistory((previous) => redoHistory(previous));
              }}
              onChange={(value) => {
                reset();
                setHistory((previous) => commitHistory(previous, value));
              }}
            />
          </>
        )}
      </section>
    </AreaClipboard.Provider>
  );
}
