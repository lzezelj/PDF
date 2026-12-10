import type { PreparedPreviews } from '../../pdf/preparedPreviews';
import { Skeleton } from '../../shared/Skeleton';
import { documentName } from '../../files/documentName';
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardCode,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { Modifier } from '@dnd-kit/core';
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { emptyEdits } from '../../pdf/pagePlan';
import type { AreaOverlay, PageEdits, TextOverlay } from '../../pdf/pagePlan';
import { pageKey, visiblePages } from '../../pdf/workspacePlan';
import type {
  PageReference,
  WorkspaceDocument,
  WorkspacePlan,
} from '../../pdf/workspacePlan';
import { TrashIcon } from '../../shared/TrashIcon';
import { PageCanvas } from './PageCanvas';
import { PageEditor } from './PageEditor';

type Props = {
  prepared: PreparedPreviews;
  documents: WorkspaceDocument[];
  pages: PageReference[];
  selected: string[];
  disabled: boolean;
  plan: WorkspacePlan;
  onToggle: (page: PageReference) => void;
  onAddPage?: () => void;
  onRotate: (page: PageReference) => void;
  onDelete: (page: PageReference) => void;
  onSave: (documentId: string, value: PageEdits) => void | Promise<boolean>;
  onReorder: (pages: PageReference[]) => void;
};

export function PagePreviews({
  prepared,
  documents,
  pages,
  selected,
  disabled,
  plan,
  onToggle,
  onRotate,
  onAddPage,
  onDelete,
  onSave,
  onReorder,
}: Props) {
  const [previews, setPreviews] = useState<Record<string, PDFDocumentProxy>>(
    () =>
      Object.fromEntries(
        documents.flatMap((document) => {
          const pdf = prepared.records.get(document.file)?.pdf;
          return pdf ? [[document.id, pdf]] : [];
        }),
      ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<PageReference | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      scrollBehavior: 'auto',
      keyboardCodes: {
        start: [KeyboardCode.Enter],
        end: [KeyboardCode.Enter],
        cancel: [KeyboardCode.Esc, KeyboardCode.Tab],
      },
    }),
  );
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setPreviews(
      Object.fromEntries(
        documents.flatMap((document) => {
          const pdf = prepared.records.get(document.file)?.pdf;
          return pdf ? [[document.id, pdf]] : [];
        }),
      ),
    );
    setErrors({});
    setEditing(null);
    for (const document of documents) {
      if (prepared.records.get(document.file)?.pdf) continue;
      void prepared
        .prepare(document.file, 0, controller.signal)
        .then((item) => {
          if (active && item.pdf)
            setPreviews((previous) => ({
              ...previous,
              [document.id]: item.pdf!,
            }));
        })
        .catch(() => {
          if (active)
            setErrors((previous) => ({
              ...previous,
              [document.id]:
                'Could not render previews. Try another PDF or image.',
            }));
        });
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [documents, prepared]);

  const restrictToGrid: Modifier = ({ transform, draggingNodeRect }) => {
    const bounds = grid.current?.getBoundingClientRect();
    if (!bounds || !draggingNodeRect) return transform;
    const minX = bounds.left + 8 - draggingNodeRect.left;
    const maxX = Math.max(minX, bounds.right - 8 - draggingNodeRect.right);
    const minY = bounds.top + 8 - draggingNodeRect.top;
    const maxY = Math.max(minY, bounds.bottom - 8 - draggingNodeRect.bottom);
    return {
      ...transform,
      x: Math.min(maxX, Math.max(minX, transform.x)),
      y: Math.min(maxY, Math.max(minY, transform.y)),
    };
  };
  const byId = new Map(documents.map((document) => [document.id, document]));
  let nextNumber = 1;
  const documentNumbers = new Map(
    documents.map((document) => {
      const first = document.firstPageNumber ?? nextNumber;
      nextNumber = first + document.pages;
      return [document.id, first];
    }),
  );
  const numberOf = (page: PageReference) =>
    byId.get(page.documentId)?.pageNumbers?.[page.index] ??
    (documentNumbers.get(page.documentId) ?? 1) + page.index;
  function label(page: PageReference) {
    return `Page ${numberOf(page)}`;
  }
  const activePage = pages.find((page) => pageKey(page) === dragging);
  const editingPreview = editing ? previews[editing.documentId] : undefined;
  return (
    <>
      <details className="page-order-help">
        <summary>Selection &amp; reordering</summary>
        <p className="muted">
          Click to select. Drag a thumbnail to reorder; on touch, hold briefly
          before dragging. With a keyboard, Space selects; Enter picks up, arrow
          keys move, Enter drops, and Escape cancels.
        </p>
      </details>
      {Object.entries(errors).map(([id, message]) => (
        <p role="alert" key={id}>
          {byId.get(id) ? documentName(byId.get(id)!) : ''}: {message}
        </p>
      ))}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[restrictToGrid]}
        autoScroll={{ canScroll: (element) => element === grid.current }}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              'Press Space to select a page. Press Enter to start moving it, use the arrow keys to change position, Enter to drop, or Escape to cancel.',
          },
        }}
        onDragStart={({ active }) => setDragging(String(active.id))}
        onDragCancel={() => setDragging(null)}
        onDragEnd={({ active, over }) => {
          setDragging(null);
          if (disabled || !over || active.id === over.id) return;
          const from = pages.findIndex((page) => pageKey(page) === active.id);
          const to = pages.findIndex((page) => pageKey(page) === over.id);
          if (from >= 0 && to >= 0) onReorder(arrayMove(pages, from, to));
        }}
      >
        <SortableContext
          items={pages.map(pageKey)}
          strategy={rectSortingStrategy}
        >
          <div ref={grid} className="page-grid" aria-label="PDF pages">
            {pages.map((page) => (
              <PageThumbnail
                key={pageKey(page)}
                page={page}
                document={
                  prepared.records.get(byId.get(page.documentId)!.file)?.pdf ??
                  previews[page.documentId]
                }
                initialCanvas={prepared.records
                  .get(byId.get(page.documentId)!.file)
                  ?.thumbnails.get(page.index)}
                sourceName={documentName(byId.get(page.documentId)!)}
                label={label(page)}
                pageNumber={numberOf(page)}
                selected={selected.includes(pageKey(page))}
                texts={plan.edits[page.documentId]?.texts?.[page.index]}
                areas={plan.edits[page.documentId]?.areas?.[page.index]}
                redaction={
                  plan.edits[page.documentId]?.redactions?.[page.index]
                }
                disabled={disabled}
                onToggle={() => onToggle(page)}
                rotation={
                  plan.edits[page.documentId]?.rotations[page.index] ?? 0
                }
                onEdit={() => setEditing(page)}
                onRotate={() => onRotate(page)}
                onDelete={() => onDelete(page)}
                canDelete={visiblePages(plan, page.documentId).length > 1}
                previewFailed={Boolean(errors[page.documentId])}
              />
            ))}
            {onAddPage && (
              <button
                type="button"
                className="add-page-tile"
                aria-label="Add blank page"
                title="Add a portrait A4 page at the end"
                disabled={disabled || Boolean(dragging)}
                onClick={onAddPage}
              >
                <span aria-hidden="true">+</span>
              </button>
            )}
          </div>
        </SortableContext>
        <DragOverlay dropAnimation={null}>
          {activePage && (
            <div className="page-drag-overlay" aria-hidden="true">
              <div className="page-image">
                {previews[activePage.documentId] && (
                  <PageCanvas
                    document={previews[activePage.documentId]}
                    index={activePage.index}
                    redaction={
                      plan.edits[activePage.documentId]?.redactions?.[
                        activePage.index
                      ]
                    }
                    areas={
                      plan.edits[activePage.documentId]?.areas?.[
                        activePage.index
                      ]
                    }
                    texts={
                      plan.edits[activePage.documentId]?.texts?.[
                        activePage.index
                      ]
                    }
                    rotation={
                      plan.edits[activePage.documentId]?.rotations[
                        activePage.index
                      ] ?? 0
                    }
                  />
                )}
              </div>
              <PageCaption
                pageNumber={numberOf(activePage)}
                sourceName={documentName(byId.get(activePage.documentId)!)}
                selected={selected.includes(pageKey(activePage))}
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {editing && editingPreview && (
        <PageEditor
          key={pageKey(editing)}
          document={editingPreview}
          nativeImage={['jpg', 'png'].includes(
            byId.get(editing.documentId)!.kind ?? 'pdf',
          )}
          index={editing.index}
          pageNumber={numberOf(editing)}
          sourceName={documentName(byId.get(editing.documentId)!)}
          edits={plan.edits[editing.documentId] ?? emptyEdits}
          disabled={disabled}
          canDelete={visiblePages(plan, editing.documentId).length > 1}
          onClose={() => setEditing(null)}
          onSave={(value) => onSave(editing.documentId, value)}
        />
      )}
    </>
  );
}

function PageThumbnail({
  page,
  document,
  sourceName,
  label,
  pageNumber,
  selected,
  texts,
  areas,
  redaction,
  disabled,
  onToggle,
  rotation,
  onEdit,
  onRotate,
  onDelete,
  canDelete,
  previewFailed,
  initialCanvas,
}: {
  page: PageReference;
  document?: PDFDocumentProxy;
  sourceName: string;
  label: string;
  pageNumber: number;
  selected: boolean;
  texts?: TextOverlay[];
  areas?: AreaOverlay[];
  redaction?: AreaOverlay;
  disabled: boolean;
  onToggle: () => void;
  rotation: number;
  onEdit: () => void;
  onRotate: () => void;
  onDelete: () => void;
  canDelete: boolean;
  previewFailed: boolean;
  initialCanvas?: HTMLCanvasElement;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(Boolean(initialCanvas));
  const [toolsOpen, setToolsOpen] = useState(false);
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    isDragging,
    isOver,
  } = useSortable({
    id: pageKey(page),
    disabled,
    animateLayoutChanges: () => false,
  });
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: '200px' },
    );
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const suffix = `page ${pageNumber}`;
  return (
    <div
      data-page-key={pageKey(page)}
      ref={(node) => {
        container.current = node;
        setNodeRef(node);
      }}
      className={`page-card ${selected ? 'selected' : ''} ${isDragging ? 'dragging' : ''} ${isOver && !isDragging ? 'drop-target' : ''} ${toolsOpen ? 'tools-open' : ''}`}
    >
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        type="button"
        className="page-select"
        aria-pressed={selected}
        aria-label={label}
        disabled={disabled}
        onClick={() => {
          setToolsOpen(false);
          onToggle();
        }}
      >
        <span className="page-image">
          {visible && document ? (
            <PageCanvas
              initialCanvas={
                !rotation && !texts?.length && !areas?.length && !redaction
                  ? initialCanvas
                  : undefined
              }
              document={document}
              index={page.index}
              rotation={rotation}
              texts={texts}
              areas={areas}
              redaction={redaction}
            />
          ) : previewFailed ? (
            <span className="muted">Preview unavailable</span>
          ) : (
            <Skeleton label="Loading page preview" variant="page" />
          )}
        </span>
        <PageCaption
          pageNumber={pageNumber}
          sourceName={sourceName}
          selected={selected}
        />
      </button>
      {isDragging && (
        <span className="drag-placeholder-label" aria-hidden="true">
          Original position
        </span>
      )}
      <div
        className="page-quick-actions"
        role="group"
        aria-label={`Controls for ${suffix}`}
      >
        <button
          type="button"
          aria-label={`Edit ${suffix}`}
          title="Edit page"
          disabled={disabled || !document}
          onClick={() => {
            setToolsOpen(false);
            onEdit();
          }}
        >
          ✎
        </button>
        <button
          type="button"
          aria-label={`Rotate ${suffix} clockwise`}
          title="Rotate clockwise"
          disabled={disabled}
          onClick={() => {
            setToolsOpen(false);
            onRotate();
          }}
        >
          ↻
        </button>
        <button
          type="button"
          className="danger"
          aria-label={`Delete ${suffix}`}
          title={
            canDelete
              ? 'Delete page'
              : 'Keep at least one page in this document'
          }
          disabled={disabled || !canDelete}
          onClick={() => {
            setToolsOpen(false);
            onDelete();
          }}
        >
          <TrashIcon />
        </button>
      </div>
      <button
        type="button"
        className="touch-tools-toggle"
        aria-label={`Page ${pageNumber} tools`}
        aria-expanded={toolsOpen}
        disabled={disabled}
        onClick={() => setToolsOpen((previous) => !previous)}
      >
        Page tools
      </button>
    </div>
  );
}

function PageCaption({
  pageNumber,
  sourceName,
  selected,
}: {
  pageNumber: number;
  sourceName: string;
  selected: boolean;
}) {
  return (
    <>
      <span className="page-label">
        {selected ? '✓ ' : ''}Page {pageNumber}
      </span>
      <span className="source-label" title={sourceName}>
        {sourceName}
      </span>
    </>
  );
}
