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
  disabled: boolean;
  plan: WorkspacePlan;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onChange: (plan: WorkspacePlan) => void;
};

export function SplitPanel({
  documents,
  disabled,
  plan,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onChange,
}: Props) {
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
  const [downloads, setDownloads] = useState<Download[]>([]);
  const resources = useRef<{ worker: Worker | null; urls: string[] }>({
    worker: null,
    urls: [],
  });
  const documentId = documents.some(({ id }) => id === filter) ? filter : '';
  const pages = visiblePages(plan, documentId);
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
    onChange(next);
  }
  function edit(documentId: string, value: PageEdits) {
    change({ ...plan, edits: { ...plan.edits, [documentId]: value } });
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
    reset();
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
            const results = event.data.outputs.map(({ name, bytes }) => {
              const url = URL.createObjectURL(
                new Blob([bytes], { type: 'application/pdf' }),
              );
              resources.current.urls.push(url);
              return { name, url };
            });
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
      <h3>Organize pages</h3>
      <p>
        {imageOnly
          ? 'Select images to convert into one combined PDF or separate PDFs, or export them in another image format. '
          : 'Select previews to extract or split pages. '}
        Reorder pages across documents in the combined workspace, or filter by
        source. Originals stay unchanged. Forms, bookmarks, and signatures may
        not survive editing.
      </p>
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
        {documents.map(({ id, file }) => (
          <option key={id} value={id}>
            {file.name} ({visiblePages(plan, id).length} pages)
          </option>
        ))}
      </select>
      <div className="page-toolbar">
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
      <div className="page-toolbar">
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
            <a href={url} download={name}>
              Download {name}
            </a>
          </li>
        ))}
      </ul>
      <ImageConversions
        documents={documents}
        selected={activeSelection}
        plan={plan}
        disabled={locked}
      />
    </div>
  );
}
