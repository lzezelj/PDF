import { CompressionPanel } from './CompressionPanel';
import type { PreparedPreviews } from '../../pdf/preparedPreviews';
import { chooseSave } from '../../files/saveFile';
import { Skeleton } from '../../shared/Skeleton';
import { documentName, workspaceFilename } from '../../files/documentName';
import { DownloadLink } from '../../shared/DownloadLink';
import { useProcessingGuard } from '../../shared/ProcessingProvider';
import { useUndoRedoShortcuts } from '../../shared/useUndoRedoShortcuts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PagePreviews } from './PagePreviews';
import type { WorkspaceRequest } from '../../pdf/processWorkspace';
import type { PageEdits } from '../../pdf/pagePlan';
import { emptyEdits } from '../../pdf/pagePlan';
import {
  pageKey,
  reorderVisiblePages,
  visiblePages,
} from '../../pdf/workspacePlan';
import type {
  PageReference,
  WorkspaceDocument,
  WorkspacePlan,
} from '../../pdf/workspacePlan';
import type { SplitResponse } from '../../workers/split.worker';
import { ImageConversions } from './ImageConversions';
import { getEditorFontBytes } from '../../fonts/editorFont';

type Download = { name: string; url: string; blob: Blob };
type Props = {
  prepared: PreparedPreviews;
  documents: WorkspaceDocument[];
  onAddPage: (
    after: PageReference,
    landscape: boolean,
    sourceId?: string,
  ) => Promise<void>;
  disabled: boolean;
  plan: WorkspacePlan;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onChange: (plan: WorkspacePlan) => void | Promise<boolean>;
};

export function SplitPanel({
  prepared,
  documents,
  onAddPage,
  disabled,
  plan,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onChange,
}: Props) {
  const guard = useProcessingGuard();
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string[]>(() =>
    visiblePages(plan).map(pageKey),
  );
  const knownDocuments = useRef(
    new Set(documents.map((document) => document.id)),
  );
  useLayoutEffect(() => {
    const added = documents.some(({ id }) => !knownDocuments.current.has(id));
    knownDocuments.current = new Set(documents.map(({ id }) => id));
    if (added) setSelected(visiblePages(plan).map(pageKey));
  }, [documents]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [downloads, setDownloads] = useState<Download[]>([]);
  const resources = useRef<{
    worker: Worker | null;
    urls: string[];
    release?: () => void;
    controller?: AbortController;
  }>({
    worker: null,
    urls: [],
  });
  const documentId = documents.some(({ id }) => id === filter) ? filter : '';
  const pages = visiblePages(plan, documentId);
  const lastPdfPage = [...pages]
    .reverse()
    .find(
      (page) =>
        (documents.find(({ id }) => id === page.documentId)?.kind ?? 'pdf') ===
        'pdf',
    );
  const activeSelection = pages.filter((page) =>
    selected.includes(pageKey(page)),
  );
  const locked = working || disabled;
  const root = useRef<HTMLDivElement>(null);
  useUndoRedoShortcuts(
    root,
    () => {
      if (canUndo) {
        reset();
        onUndo();
      }
    },
    () => {
      if (canRedo) {
        reset();
        onRedo();
      }
    },
    locked,
    true,
  );
  const imageOnly = documents.every(
    (document) => document.kind === 'png' || document.kind === 'jpg',
  );
  const sourceOrder = documents.flatMap((document) =>
    Array.from({ length: document.pages }, (_, index) =>
      pageKey({ documentId: document.id, index }),
    ),
  );
  const hasEdits =
    documents.some(
      (document) =>
        document.originalPages !== undefined &&
        pages.some(
          (page) =>
            page.documentId === document.id &&
            page.index >= document.originalPages!,
        ),
    ) ||
    Object.values(plan.edits).some(
      (edits) =>
        edits.deleted.length ||
        Object.values(edits.rotations).some(Boolean) ||
        Object.values(edits.texts ?? {}).some((texts) => texts.length) ||
        Object.values(edits.areas ?? {}).some((areas) => areas.length) ||
        Object.keys(edits.redactions ?? {}).length > 0,
    ) ||
    plan.order.some((page, index) => {
      return pageKey(page) !== sourceOrder[index];
    });

  function release() {
    resources.current.controller?.abort();
    resources.current.controller = undefined;
    resources.current.release?.();
    resources.current.release = undefined;
    resources.current.worker?.terminate();
    resources.current.worker = null;
    resources.current.urls.forEach((url) => URL.revokeObjectURL(url));
    resources.current.urls = [];
  }
  useEffect(() => release, []);
  // Invalidate outputs when files, filtering, edits, or history change.
  const revision = JSON.stringify(plan);
  useEffect(() => {
    release();
    setWorking(false);
    setDownloads([]);
    setError('');
  }, [documents, revision, documentId]);
  function reset() {
    release();
    setWorking(false);
    setError('');
    setDownloads([]);
  }
  function change(next: WorkspacePlan) {
    reset();
    return onChange(next);
  }
  function edit(documentId: string, value: PageEdits) {
    return change({ ...plan, edits: { ...plan.edits, [documentId]: value } });
  }
  function rotate(page: PageReference) {
    const edits = plan.edits[page.documentId] ?? emptyEdits;
    edit(page.documentId, {
      ...edits,
      rotations: {
        ...edits.rotations,
        [page.index]: ((edits.rotations[page.index] ?? 0) + 90) % 360,
      },
    });
  }
  function deletePage(page: PageReference) {
    if (visiblePages(plan, page.documentId).length <= 1) return;
    const edits = plan.edits[page.documentId] ?? emptyEdits;
    edit(page.documentId, {
      ...edits,
      deleted: [...edits.deleted, page.index],
    });
  }
  async function generate(operation: WorkspaceRequest['action']) {
    const finish = guard.tryStart();
    if (!finish) return;
    reset();
    resources.current.release = finish;
    setWorking(true);
    const controller = new AbortController();
    resources.current.controller = controller;
    try {
      const save =
        operation === 'pages'
          ? undefined
          : await chooseSave(
              workspaceFilename(
                documents,
                operation === 'edited' ? pages : activeSelection,
                operation,
              ),
            );
      if (controller.signal.aborted) return;
      if (save === null) {
        reset();
        return;
      }
      const task = new Worker(
        new URL('../../workers/split.worker.ts', import.meta.url),
        { type: 'module' },
      );
      resources.current.worker = task;
      task.onmessage = async (event: MessageEvent<SplitResponse>) => {
        if (resources.current.worker !== task) return;
        try {
          if (!event.data.ok) setError(event.data.error);
          else {
            const results = event.data.outputs.map(({ name, bytes }) => {
              const blob = new Blob([bytes], { type: 'application/pdf' });
              const url = URL.createObjectURL(blob);
              resources.current.urls.push(url);
              return { name, url, blob };
            });
            if (save && results[0]) {
              try {
                const outcome = await save.write(
                  results[0].blob,
                  results[0].url,
                  controller.signal,
                );
                if (outcome === 'saved' && !controller.signal.aborted) {
                  setDownloads([]);
                  URL.revokeObjectURL(results[0].url);
                  resources.current.urls = resources.current.urls.filter(
                    (url) => url !== results[0].url,
                  );
                }
              } catch {
                if (!controller.signal.aborted) {
                  setError(
                    'Could not prepare or save downloads. Try the main download button again.',
                  );
                }
              }
            } else setDownloads(results);
          }
        } catch {
          if (!controller.signal.aborted) {
            reset();
            setError('Could not prepare or save downloads. Try fewer pages.');
          }
        } finally {
          task.terminate();
          finish();
          if (resources.current.controller === controller) {
            resources.current.worker = null;
            resources.current.release = undefined;
            resources.current.controller = undefined;
            setWorking(false);
          }
        }
      };
      task.onerror = (event) => {
        event.preventDefault();
        if (resources.current.worker !== task) return;
        reset();
        setError('Processing failed. Try fewer pages or another PDF.');
      };
      const request: WorkspaceRequest = {
        documents,
        plan,
        action: operation,
        selected: activeSelection,
        documentId,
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
          if (resources.current.worker === task) task.postMessage(request);
        } catch {
          if (resources.current.worker === task) {
            reset();
            setError('Could not load the local text font.');
          }
        }
      })();
    } catch {
      if (!controller.signal.aborted) {
        reset();
        setError('Could not start PDF processing or open Save As.');
      }
    }
  }

  return (
    <div ref={root} className="split-panel">
      <div className="workspace-heading">
        <div>
          <p className="eyebrow">Your workspace</p>
          <h3>Organize pages</h3>
        </div>
        <span className="page-count">
          {pages.length} {pages.length === 1 ? 'page' : 'pages'}
        </span>
      </div>
      <details className="workspace-help">
        <summary>How the workspace works</summary>
        <p>
          {imageOnly
            ? 'Select images to convert into one combined PDF or separate PDFs, or export them in another image format. '
            : 'Select previews to extract or split pages. '}
          Reorder pages across documents in the combined workspace, or filter by
          source. Originals stay unchanged. Forms, bookmarks, and signatures may
          not survive editing.
        </p>
      </details>
      <div className="workspace-filter">
        <label htmlFor="split-document">Show pages</label>
        <select
          id="split-document"
          value={documentId}
          disabled={locked || !documents.length}
          onChange={(event) => {
            reset();
            setFilter(event.target.value);
          }}
        >
          <option value="">
            All documents ({visiblePages(plan).length} pages)
          </option>
          {documents.map((document) => (
            <option key={document.id} value={document.id}>
              {documentName(document)} ({visiblePages(plan, document.id).length}{' '}
              pages)
            </option>
          ))}
        </select>
      </div>
      <div className="page-toolbar selection-toolbar">
        <div
          role="group"
          aria-label="Workspace history"
          className="history-tools"
        >
          <button
            type="button"
            disabled={locked || !canUndo}
            onClick={() => {
              reset();
              onUndo();
            }}
          >
            Undo
          </button>
          <button
            type="button"
            disabled={locked || !canRedo}
            onClick={() => {
              reset();
              onRedo();
            }}
          >
            Redo
          </button>
        </div>
        <button
          type="button"
          disabled={locked || !pages.length}
          onClick={() => {
            reset();
            setSelected(pages.map(pageKey));
          }}
        >
          Select all pages
        </button>
        <button
          type="button"
          disabled={locked || !activeSelection.length}
          onClick={() => {
            reset();
            setSelected([]);
          }}
        >
          Deselect all
        </button>
        <span role="status">
          {activeSelection.length} of {pages.length} visible pages selected
        </span>
      </div>
      {disabled && !working && (
        <Skeleton label="Processing workspace" count={1} />
      )}
      {documents.length ? (
        <>
          <PagePreviews
            prepared={prepared}
            documents={documents}
            pages={pages}
            selected={activeSelection.map(pageKey)}
            disabled={locked}
            plan={plan}
            onAddPage={
              lastPdfPage
                ? () =>
                    void onAddPage(pages.at(-1)!, false, lastPdfPage.documentId)
                : undefined
            }
            onRotate={rotate}
            onDelete={deletePage}
            onSave={edit}
            onReorder={(order) => change(reorderVisiblePages(plan, order))}
            onToggle={(page) => {
              reset();
              const key = pageKey(page);
              setSelected((previous) =>
                previous.includes(key)
                  ? previous.filter((id) => id !== key)
                  : [...previous, key],
              );
            }}
          />
        </>
      ) : (
        <p>Add a PDF to organize its pages.</p>
      )}
      <section className="export-actions" aria-label="PDF export">
        <div className="page-toolbar edited-download">
          <button
            type="button"
            disabled={locked || !hasEdits || !pages.length}
            onClick={() => void generate('edited')}
          >
            Download edited PDF
          </button>
          <button
            type="button"
            disabled={locked || !activeSelection.length}
            onClick={() => void generate('extract')}
          >
            Download selected pages as PDF
          </button>
          <button
            type="button"
            disabled={locked || !activeSelection.length}
            onClick={() => void generate('pages')}
          >
            Split selected pages as individual PDFs
          </button>
        </div>
        <p className="muted">
          Edits and workspace order apply to all exports. Your browser controls
          the save location and filename; where Save As is unavailable, its
          download settings apply.
        </p>
        {working && <Skeleton label="Preparing PDF downloads" count={2} />}
        {error && <p role="alert">{error}</p>}
        {downloads.length > 0 && (
          <button
            type="button"
            onClick={reset}
            aria-label="Close split downloads"
          >
            Close
          </button>
        )}
        <ul className="pdf-downloads">
          {downloads.map(({ name, url, blob }) => (
            <li key={url}>
              <DownloadLink
                url={url}
                name={name}
                blob={blob}
                onSaved={() => setError('')}
              />
            </li>
          ))}
        </ul>
      </section>
      <ImageConversions
        documents={documents}
        selected={activeSelection}
        plan={plan}
        disabled={locked}
      />
      <CompressionPanel
        documents={documents}
        plan={plan}
        selected={activeSelection}
        documentId={documentId}
      />
    </div>
  );
}
