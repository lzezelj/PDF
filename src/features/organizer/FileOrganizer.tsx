import { createPreparedPreviews } from '../../pdf/preparedPreviews';
import { useLoadingDelay } from '../../shared/useLoadingDelay';
import { Skeleton } from '../../shared/Skeleton';
import { usePdfSizes } from './usePdfSizes';
import { editedSizeKey } from '../../pdf/editedSizeKey';
import { documentName } from '../../files/documentName';
import { DownloadLink } from '../../shared/DownloadLink';
import { useProcessingGuard } from '../../shared/ProcessingProvider';
import { ConfirmDialog } from '../../shared/ConfirmDialog';
import { pdfSizeIssue } from '../../files/pdfLimits';
import { AreaClipboard } from './AreaClipboard';
import type { AreaOverlay } from '../../pdf/pagePlan';
import { useEffect, useRef, useState } from 'react';
import { detectFileType } from '../../files/fileType';
import { imageTask } from '../../images/imageTask';
import type { PageReference, WorkspaceDocument } from '../../pdf/workspacePlan';
import { useMerge } from './useMerge';
import { inspectFile } from './inspectFile';
import { SplitPanel } from './SplitPanel';
import {
  emptyWorkspace,
  restoreDocument,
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
  const guard = useProcessingGuard();
  const [prepared] = useState(createPreparedPreviews);
  useEffect(() => () => prepared.clear(), [prepared]);
  const [sourcesOpen, setSourcesOpen] = useState(
    () => window.matchMedia('(min-width: 1080px)').matches,
  );
  const importRelease = useRef<(() => void) | null>(null);
  const [restoring, setRestoring] = useState<SelectedDocument | null>(null);
  const clipboard = useRef<AreaOverlay | null>(null);
  const previousDocuments = useRef<string[]>([]);
  const [documents, setDocuments] = useState<SelectedDocument[]>([]);
  const pdfSizes = usePdfSizes(documents);
  useEffect(
    () => prepared.retain(documents.map((document) => document.file)),
    [documents, prepared],
  );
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
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1080px)');
    const update = () => setSourcesOpen(media.matches || issues.length > 0);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [issues.length]);
  useEffect(() => {
    if (issues.length) setSourcesOpen(true);
  }, [issues.length]);
  const [checking, setChecking] = useState(false);
  const slowImport = useLoadingDelay(checking);
  const [status, setStatus] = useState('No documents selected.');
  const busy = useRef(false);
  const generation = useRef(0);
  const nextPageNumber = useRef(1);
  const input = useRef<HTMLInputElement>(null);
  const inspection = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      inspection.current?.abort();
      importRelease.current?.();
    },
    [],
  );
  const { merge, reset, merging, download, error, blob } = useMerge();

  async function addFiles(files: File[]) {
    if (!files.length) return;
    if (busy.current || merging || guard.isBusy()) {
      setIssues([
        {
          id: crypto.randomUUID(),
          name: 'Upload busy',
          message:
            'Wait for the current operation to finish before adding more files.',
        },
      ]);
      return;
    }
    const release = guard.tryStart();
    if (!release) return;
    importRelease.current = release;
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

    let thumbnailBudget = 6;
    let totalPdfBytes = documents
      .filter((document) => (document.kind ?? 'pdf') === 'pdf')
      .reduce(
        (total, document) =>
          total + (document.originalFile ?? document.file).size,
        0,
      );
    for (const file of files) {
      const id = crypto.randomUUID();
      try {
        const kind = await detectFileType(file);
        controller.signal.throwIfAborted();
        if (kind === 'pdf') {
          const issue = pdfSizeIssue(file.size, totalPdfBytes);
          if (issue) throw new Error(issue);
          const result = await inspectFile(file, controller.signal);
          if (result.error || !result.pages)
            throw new Error(result.error ?? 'This PDF is unreadable.');
          await prepared.prepare(file, thumbnailBudget, controller.signal);
          controller.signal.throwIfAborted();
          accepted.push({ id, file, pages: result.pages, kind });
          thumbnailBudget = Math.max(0, thumbnailBudget - result.pages);
          totalPdfBytes += file.size;
        } else {
          const bytes = await imageTask(
            { action: 'import', file },
            controller.signal,
          );
          const workingFile = new File([bytes], file.name, {
            type: 'application/pdf',
          });
          await prepared.prepare(
            workingFile,
            thumbnailBudget,
            controller.signal,
          );
          controller.signal.throwIfAborted();
          thumbnailBudget = Math.max(0, thumbnailBudget - 1);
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
    release();
    if (importRelease.current === release) importRelease.current = null;
    if (currentGeneration === generation.current) {
      busy.current = false;
      setChecking(false);
    }
  }

  const blankWorker = useRef<Worker | null>(null);
  useEffect(() => () => blankWorker.current?.terminate(), []);
  async function addBlankPage(
    after: PageReference,
    landscape: boolean,
    sourceId?: string,
  ) {
    const source = documents.find(
      (document) => document.id === (sourceId ?? after.documentId),
    );
    if (!source || (source.kind ?? 'pdf') !== 'pdf') return;
    const release = guard.tryStart();
    if (!release) return;
    importRelease.current = release;
    const currentGeneration = generation.current;
    busy.current = true;
    setChecking(true);
    reset();
    const controller = new AbortController();
    inspection.current = controller;
    try {
      const bytes = await new Promise<Uint8Array<ArrayBuffer>>(
        (resolve, reject) => {
          const worker = new Worker(
            new URL('../../workers/blank.worker.ts', import.meta.url),
            { type: 'module' },
          );
          blankWorker.current = worker;
          controller.signal.addEventListener(
            'abort',
            () => {
              worker.terminate();
              reject(new DOMException('Cancelled', 'AbortError'));
            },
            { once: true },
          );
          worker.onmessage = (
            event: MessageEvent<{
              ok: boolean;
              bytes: Uint8Array<ArrayBuffer>;
              error?: string;
            }>,
          ) => {
            worker.terminate();
            blankWorker.current = null;
            if (event.data.ok) resolve(event.data.bytes);
            else reject(new Error(event.data.error));
          };
          worker.onerror = () => {
            worker.terminate();
            blankWorker.current = null;
            reject(new Error('Could not add a blank page.'));
          };
          worker.postMessage({ file: source.file, landscape });
        },
      );
      if (currentGeneration !== generation.current) return;
      const index = source.pages;
      const nextSource = {
        ...source,
        file: new File([bytes], source.file.name, { type: 'application/pdf' }),
        originalFile: source.originalFile ?? source.file,
        originalPages: source.originalPages ?? source.pages,
        pages: source.pages + 1,
        pageNumbers: [
          ...(source.pageNumbers ??
            Array.from(
              { length: source.pages },
              (_, i) => (source.firstPageNumber ?? 1) + i,
            )),
          nextPageNumber.current++,
        ],
      };
      const nextDocuments = documents.map((document) =>
        document.id === source.id ? nextSource : document,
      );
      await prepared.prepare(nextSource.file, 6, controller.signal);
      if (currentGeneration !== generation.current) return;
      const nextHistory = (() => {
        const previous = history;
        const hidden = (value: typeof plan) => {
          const next = reconcileWorkspace(value, nextDocuments);
          const edits = next.edits[source.id] ?? { deleted: [], rotations: {} };
          return {
            ...next,
            edits: {
              ...next.edits,
              [source.id]: { ...edits, deleted: [...edits.deleted, index] },
            },
          };
        };
        const reconciled = {
          past: previous.past.map(hidden),
          present: hidden(previous.present),
          future: previous.future.map(hidden),
        };
        const newPage = { documentId: source.id, index };
        const order = reconciled.present.order.filter(
          (page) => !(page.documentId === source.id && page.index === index),
        );
        const position = order.findIndex(
          (page) =>
            page.documentId === after.documentId && page.index === after.index,
        );
        order.splice(position + 1, 0, newPage);
        const edits = reconciled.present.edits[source.id];
        return commitHistory(reconciled, {
          ...reconciled.present,
          order,
          edits: {
            ...reconciled.present.edits,
            [source.id]: {
              ...edits,
              deleted: edits.deleted.filter((i) => i !== index),
            },
          },
        });
      })();
      release();
      await pdfSizes.apply(nextDocuments, nextHistory.present, () => {
        if (currentGeneration !== generation.current) return;
        setHistory(nextHistory);
        setDocuments(nextDocuments);
        setStatus('Blank A4 page added.');
      });
    } catch (reason) {
      if (currentGeneration === generation.current)
        setIssues([
          {
            id: crypto.randomUUID(),
            name: source.file.name,
            message:
              reason instanceof Error
                ? reason.message
                : 'Could not add a blank page.',
          },
        ]);
    } finally {
      release();
      if (importRelease.current === release) importRelease.current = null;
      if (currentGeneration === generation.current) {
        busy.current = false;
        setChecking(false);
      }
    }
  }
  function clearAll() {
    blankWorker.current?.terminate();
    blankWorker.current = null;
    prepared.clear();
    pdfSizes.clear();
    clipboard.current = null;
    inspection.current?.abort();
    importRelease.current?.();
    importRelease.current = null;
    busy.current = false;
    setChecking(false);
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
        className={`file-organizer ${documents.length ? 'has-documents' : 'empty-workspace'}`}
        aria-labelledby="documents-heading"
        aria-busy={guard.busy}
      >
        <details
          className="source-panel"
          open={!documents.length || sourcesOpen}
          onToggle={(event) => {
            if (documents.length) setSourcesOpen(event.currentTarget.open);
          }}
        >
          <summary className="source-summary">
            Files &amp; uploads{' '}
            <span>
              {documents.length} {documents.length === 1 ? 'file' : 'files'}
            </span>
          </summary>
          <h2 id="documents-heading">Your documents</h2>
          <div
            className="file-drop"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              if (!event.dataTransfer.files.length) {
                setIssues([
                  {
                    id: crypto.randomUUID(),
                    name: 'Drop not supported',
                    message:
                      'Drop PDF, JPG or PNG files, rather than a folder or link.',
                  },
                ]);
                return;
              }
              void addFiles(Array.from(event.dataTransfer.files));
            }}
          >
            <p className="upload-title">Drop your files here</p>
            <p>PDF, JPG or PNG. Choose one file or bring a few together.</p>
            <p className="muted upload-limits">
              PDF limits: 4 MB per file and 25 MB total (decimal MB). JPG/PNG
              images remain limited to 20 megapixels.
            </p>
            <label htmlFor="pdf-files">Choose files</label>
            <input
              ref={input}
              id="pdf-files"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              multiple
              disabled={guard.busy}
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
            hidden={!documents.length && !issues.length}
          >
            Files stay in memory. PDFs are parsed and images are decoded locally
            before being added. Encrypted or unreadable files are rejected.
            Images are limited to 20 megapixels. Parsing cannot guarantee that
            every PDF feature will be preserved.
          </p>
          {(documents.length > 0 || issues.length > 0) && (
            <p className="workspace-status" role="status">
              {status}
            </p>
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
          {documents.length > 0 && (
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
                  {documents.map((document) => {
                    const { id, file, source, kind, pages } = document;
                    const name = documentName(document);
                    return (
                      <li key={id}>
                        <div className="document-info">
                          <strong>{name}</strong>
                          <span className="muted">
                            {(kind ?? 'pdf').toUpperCase()} ·{' '}
                            {editedSizeKey(document, plan)
                              ? typeof pdfSizes.size(document, plan) ===
                                'number'
                                ? `${formatFileSize(pdfSizes.size(document, plan)!)} edited PDF`
                                : 'Edited PDF size unavailable'
                              : formatFileSize((source ?? file).size)}{' '}
                            · {pages - (edits[id]?.deleted.length ?? 0)} pages
                          </span>
                          {editedSizeKey(document, plan) && (
                            <span
                              className="muted"
                              title="Upload limits use the unchanged original file size."
                            >
                              Original{' '}
                              {formatFileSize(
                                (document.originalFile ?? file).size,
                              )}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={guard.busy}
                          aria-label={`Restore original ${name}`}
                          onClick={() =>
                            setRestoring(
                              documents.find(
                                (document) => document.id === id,
                              ) ?? null,
                            )
                          }
                        >
                          Restore original
                        </button>
                        <button
                          type="button"
                          disabled={guard.busy}
                          className="quiet-danger"
                          aria-label={`Remove ${name}`}
                          onClick={() => {
                            reset();
                            setDocuments((previous) =>
                              previous.filter((item) => item.id !== id),
                            );
                            setStatus(`Removed ${name}.`);
                          }}
                        >
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
              {documents.length >= 2 && (
                <div className="merge-panel">
                  <p id="merge-note" className="muted">
                    Merge uses the combined workspace order. Forms, bookmarks,
                    and digital signatures may not survive page copying. Keep
                    your originals and check the result.
                  </p>
                  <button
                    type="button"
                    disabled={guard.busy || documents.length < 2}
                    className="primary-button"
                    aria-describedby="merge-note"
                    onClick={() => {
                      merge(documents, plan);
                    }}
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
                  {download && blob && (
                    <DownloadLink
                      key={download}
                      url={download}
                      blob={blob}
                      name="merged.pdf"
                      label="Download merged PDF"
                    />
                  )}
                </div>
              )}
            </>
          )}
        </details>
        {checking && slowImport && !documents.length && (
          <button type="button" onClick={clearAll}>
            Cancel upload
          </button>
        )}
        {checking && (
          <Skeleton
            label="Checking files locally"
            variant={documents.length ? 'lines' : 'pages'}
          />
        )}
        {merging && <Skeleton label="Merging documents" count={2} />}
        {documents.length > 0 && (
          <SplitPanel
            prepared={prepared}
            documents={documents}
            onAddPage={addBlankPage}
            disabled={guard.busy}
            plan={plan}
            canUndo={Boolean(history.past.length)}
            canRedo={Boolean(history.future.length)}
            onUndo={() => {
              reset();
              const next = undoHistory(history);
              void pdfSizes.apply(documents, next.present, () =>
                setHistory(next),
              );
            }}
            onRedo={() => {
              reset();
              const next = redoHistory(history);
              void pdfSizes.apply(documents, next.present, () =>
                setHistory(next),
              );
            }}
            onChange={(value) => {
              reset();
              return pdfSizes.apply(documents, value, () =>
                setHistory((previous) => commitHistory(previous, value)),
              );
            }}
          />
        )}
        {restoring && (
          <ConfirmDialog
            title="Restore original document?"
            confirmLabel="Restore document"
            disabled={guard.busy}
            onCancel={() => setRestoring(null)}
            onConfirm={() => {
              if (guard.isBusy()) return;
              reset();
              const next = commitHistory(
                history,
                restoreDocument(
                  history.present,
                  restoring.id,
                  restoring.originalPages,
                ),
              );
              void pdfSizes.apply(documents, next.present, () =>
                setHistory(next),
              );
              setStatus(`Restored ${documentName(restoring)}.`);
              setRestoring(null);
            }}
          >
            <p>
              All changes to <strong>{documentName(restoring)}</strong> will be
              reset, including deleted pages, page order, rotations, added text,
              fills and redactions. Other documents keep their positions.
            </p>
            <p>
              Previously redacted information will become visible again. This
              reset can be undone.
            </p>
          </ConfirmDialog>
        )}
      </section>
    </AreaClipboard.Provider>
  );
}
