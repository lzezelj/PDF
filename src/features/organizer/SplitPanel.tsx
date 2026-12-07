import { documentName, outputFilename } from '../../files/documentName';
import { DownloadLink } from '../../shared/DownloadLink';
import { useProcessingGuard } from '../../shared/ProcessingProvider';
import { useUndoRedoShortcuts } from '../../shared/useUndoRedoShortcuts';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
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
const PagePreviews = lazy(() =>
  import('./PagePreviews').then((module) => ({ default: module.PagePreviews })),
);

type Download = { name: string; url: string };
type Props = {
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
  const [selected, setSelected] = useState<string[]>([]);
  const knownDocuments = useRef(new Set<string>());
  useEffect(() => {
    const added = documents.some(({ id }) => !knownDocuments.current.has(id));
    knownDocuments.current = new Set(documents.map(({ id }) => id));
    if (added) setSelected(visiblePages(plan).map(pageKey));
  }, [documents]);
  const [action, setAction] = useState<'extract' | 'pages'>('extract');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [outputName, setOutputName] = useState('');
  const [downloads, setDownloads] = useState<Download[]>([]);
  const resources = useRef<{
    worker: Worker | null;
    urls: string[];
    release?: () => void;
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
  function generate(operation: WorkspaceRequest['action'] = action) {
    const finish = guard.tryStart();
    if (!finish) return;
    reset();
    resources.current.release = finish;
    setWorking(true);
    try {
      const task = new Worker(
        new URL('../../workers/split.worker.ts', import.meta.url),
        { type: 'module' },
      );
      resources.current.worker = task;
      task.onmessage = (event: MessageEvent<SplitResponse>) => {
        if (resources.current.worker !== task) return;
        try {
          if (!event.data.ok) setError(event.data.error);
          else {
            const results = event.data.outputs.map(
              ({ name: originalName, bytes }, index) => {
                const name = outputFilename(
                  originalName,
                  outputName,
                  'pdf',
                  operation === 'pages' ? `page-${index + 1}` : undefined,
                );
                const url = URL.createObjectURL(
                  new Blob([bytes], { type: 'application/pdf' }),
                );
                resources.current.urls.push(url);
                return { name, url };
              },
            );
            setDownloads(results);
            if (operation === 'edited' && results[0]) {
              const link = globalThis.document.createElement('a');
              link.href = results[0].url;
              link.download = results[0].name;
              globalThis.document.body.append(link);
              link.click();
              link.remove();
            }
          }
        } catch {
          reset();
          setError('Could not prepare downloads. Try fewer pages.');
        } finally {
          task.terminate();
          resources.current.worker = null;
          resources.current.release?.();
          resources.current.release = undefined;
          setWorking(false);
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
      reset();
      setError('Could not start PDF processing.');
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
      {documents.length ? (
        <Suspense fallback={<p role="status">Loading preview tools…</p>}>
          <PagePreviews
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
        </Suspense>
      ) : (
        <p>Add a PDF to organize its pages.</p>
      )}
      <label className="output-name" htmlFor="pdf-output-name">
        PDF download name
        <input
          id="pdf-output-name"
          aria-label="PDF download name"
          value={outputName}
          placeholder="Automatic filename"
          maxLength={160}
          disabled={locked}
          onChange={(event) => {
            reset();
            setOutputName(event.target.value);
          }}
        />
        <span className="muted">
          Used for edited PDFs and selected-page exports. Split PDFs get
          numbered filenames.
        </span>
      </label>
      <div className="page-toolbar edited-download">
        <button
          type="button"
          disabled={locked || !hasEdits || !pages.length}
          onClick={() => generate('edited')}
        >
          Download edited PDF
        </button>
        <span className="muted">
          Edits and page order apply to all exports. Downloads use the current
          document filter. Undo/Redo covers the shared workspace.
        </span>
      </div>
      <div className="export-grid">
        <section className="export-card" aria-label="PDF export">
          <h3>Export PDF</h3>
          <label htmlFor="page-action">Action on selected pages</label>
          <select
            id="page-action"
            value={action}
            disabled={locked}
            onChange={(event) => {
              reset();
              setAction(event.target.value as 'extract' | 'pages');
            }}
          >
            <option value="extract">
              {imageOnly
                ? 'Convert selected images into one PDF'
                : 'Extract selected pages into one PDF'}
            </option>
            <option value="pages">
              {imageOnly
                ? 'Convert each selected image into a separate PDF'
                : 'Split: one PDF per selected page'}
            </option>
          </select>
          <button
            type="button"
            disabled={locked || !activeSelection.length}
            className="primary-button"
            onClick={() => generate()}
          >
            Generate PDFs
          </button>
          {working && (
            <button type="button" onClick={reset}>
              Cancel
            </button>
          )}
          <p role="status">
            {working
              ? 'Processing locally…'
              : downloads.length
                ? `${downloads.length} PDF downloads ready.`
                : ''}
          </p>
          {error && <p role="alert">{error}</p>}
          <ul>
            {downloads.map(({ name, url }) => (
              <li key={url}>
                <DownloadLink key={url} url={url} name={name} />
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
      </div>
    </div>
  );
}
