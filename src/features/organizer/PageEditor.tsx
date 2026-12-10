import { Skeleton } from '../../shared/Skeleton';
import { ConfirmDialog } from '../../shared/ConfirmDialog';
import { useUndoRedoShortcuts } from '../../shared/useUndoRedoShortcuts';
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { AreaOverlay, PageEdits, TextOverlay } from '../../pdf/pagePlan';
import { validArea } from '../../pdf/areaOverlays';
import { validTextOverlay } from '../../pdf/textOverlays';
import {
  commitHistory,
  createHistory,
  undoHistory,
  redoHistory,
} from '../../shared/history';
import { IconButton } from '../../shared/IconButton';
import { TextBoxEditor } from './TextBoxEditor';

export function PageEditor({
  document,
  index,
  pageNumber,
  edits,
  disabled,
  canDelete,
  sourceName,
  nativeImage = false,
  onClose,
  onSave,
}: {
  document: PDFDocumentProxy;
  index: number;
  pageNumber: number;
  edits: PageEdits;
  disabled: boolean;
  canDelete: boolean;
  sourceName?: string;
  nativeImage?: boolean;
  onClose: () => void;
  onSave: (value: PageEdits) => void | Promise<boolean>;
}) {
  const initial = useRef({
    rotation: edits.rotations[index] ?? 0,
    deleted: false,
    texts: edits.texts?.[index] ?? [],
    areas: edits.areas?.[index] ?? [],
    redaction: edits.redactions?.[index],
  });
  const [history, setHistory] = useState(() => createHistory(initial.current));
  const [saved, setSaved] = useState(initial.current);
  const [saveStatus, setSaveStatus] = useState('');
  const [restorePrompt, setRestorePrompt] = useState(false);
  const [restoreVersion, setRestoreVersion] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const savePrompt = useRef<HTMLDialogElement>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const draft = history.present;
  const validDraft =
    draft.texts.every(validTextOverlay) &&
    draft.areas.every(validArea) &&
    (!draft.redaction ||
      (validArea(draft.redaction) && !!draft.redaction.image));
  const dirty =
    draft.rotation !== saved.rotation ||
    draft.deleted !== saved.deleted ||
    JSON.stringify(draft.texts) !== JSON.stringify(saved.texts) ||
    JSON.stringify(draft.areas) !== JSON.stringify(saved.areas) ||
    draft.redaction?.id !== saved.redaction?.id;
  const dialog = useRef<HTMLDialogElement>(null);
  useUndoRedoShortcuts(
    dialog,
    () => setHistory(undoHistory),
    () => setHistory(redoHistory),
    disabled || confirmClose || restorePrompt || processing,
    true,
  );
  const keepEditing = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = globalThis.document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
      else
        globalThis.document
          .querySelector<HTMLButtonElement>('.page-select')
          ?.focus();
    };
  }, []);
  useEffect(() => {
    const element = savePrompt.current;
    if (!confirmClose || !element) return;
    const previous = globalThis.document.activeElement;
    element.showModal();
    keepEditing.current?.focus();
    return () => {
      element.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, [confirmClose]);

  function requestClose() {
    if (saving) return;
    if (dirty) setConfirmClose(true);
    else onClose();
  }
  async function save(close = false) {
    if (disabled || processing || saving || !validDraft) return;
    if (!dirty) {
      if (close) onClose();
      return;
    }
    const next = {
      ...draft,
      texts: draft.texts.filter((text) => text.text.trim()),
    };
    const redactions = { ...edits.redactions };
    delete redactions[index];
    if (next.redaction) redactions[index] = next.redaction;
    setSaving(true);
    const result = await onSave({
      ...edits,
      rotations: { ...edits.rotations, [index]: next.rotation },
      deleted: next.deleted
        ? [...new Set([...edits.deleted, index])]
        : edits.deleted,
      areas: { ...edits.areas, [index]: next.areas },
      redactions,
      texts: { ...edits.texts, [index]: next.texts },
    });
    setSaving(false);
    if (result === false) return;
    setSaved(next);
    setHistory((previous) => ({ ...previous, present: next }));
    setSaveStatus('Changes saved to the workspace.');
    if (close || next.deleted) onClose();
  }
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const keydown = (event: KeyboardEvent) => {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        event.key.toLowerCase() !== 's'
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const activeDialog = Array.from(
        globalThis.document.querySelectorAll('dialog[open]'),
      ).at(-1);
      if (
        activeDialog !== dialog.current &&
        activeDialog !== savePrompt.current
      )
        return;
      save(confirmClose);
    };
    globalThis.document.addEventListener('keydown', keydown);
    return () => globalThis.document.removeEventListener('keydown', keydown);
  });
  function updateTexts(texts: TextOverlay[]) {
    setHistory((previous) =>
      commitHistory(previous, { ...previous.present, texts }),
    );
  }
  function redact(redaction: AreaOverlay) {
    setHistory((previous) =>
      commitHistory(previous, {
        ...previous.present,
        redaction,
        texts: [],
        areas: [],
      }),
    );
  }
  function updateAreas(areas: AreaOverlay[]) {
    setHistory((previous) =>
      commitHistory(previous, { ...previous.present, areas }),
    );
  }
  return (
    <dialog
      ref={dialog}
      className="page-editor"
      aria-labelledby="page-editor-title"
      onCancel={(event) => {
        event.preventDefault();
        if (confirmClose) setConfirmClose(false);
        else requestClose();
      }}
    >
      {restorePrompt && (
        <ConfirmDialog
          title="Restore original page?"
          confirmLabel="Restore page"
          disabled={disabled || processing}
          onCancel={() => setRestorePrompt(false)}
          onConfirm={() => {
            if (disabled || processing) return;
            setHistory((previous) =>
              commitHistory(previous, {
                rotation: 0,
                deleted: false,
                texts: [],
                areas: [],
                redaction: undefined,
              }),
            );
            setRestoreVersion((value) => value + 1);
            setRestorePrompt(false);
            setSaveStatus(
              'Original page restored in the draft. Save to apply it to the workspace.',
            );
          }}
        >
          <p>
            All changes to this page will be reset, including saved and unsaved
            rotations, added text, fills and redactions. Other pages stay
            unchanged.
          </p>
          <p>
            Previously redacted information will become visible again. Save to
            apply this reset to the workspace; Undo can restore the edits.
          </p>
        </ConfirmDialog>
      )}
      <div className="editor-header">
        <div className="editor-title">
          <h2 id="page-editor-title">Edit page {pageNumber}</h2>
          {sourceName && <p className="editor-source muted">{sourceName}</p>}
        </div>
        <IconButton
          label="Close"
          icon="close"
          disabled={saving}
          onClick={requestClose}
        />
      </div>
      {confirmClose && (
        <dialog
          ref={savePrompt}
          className="save-prompt-dialog"
          role="alertdialog"
          aria-labelledby="save-prompt-title"
          aria-describedby="save-prompt-description"
          onCancel={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setConfirmClose(false);
          }}
        >
          <h3 id="save-prompt-title">Save your changes?</h3>
          {!validDraft && (
            <p role="alert">
              Choose Keep editing to fix invalid or unsupported text before
              saving.
            </p>
          )}
          <p id="save-prompt-description">
            Save changes to the workspace or discard changes since your last
            save. Your original file stays unchanged.
          </p>
          <div className="page-toolbar">
            <button
              type="button"
              disabled={disabled || processing || !validDraft}
              onClick={() => save(true)}
            >
              Save changes
            </button>
            <button
              type="button"
              className="danger"
              disabled={saving}
              onClick={onClose}
            >
              Discard changes
            </button>
            <button
              ref={keepEditing}
              disabled={saving}
              type="button"
              onClick={() => setConfirmClose(false)}
            >
              Keep editing
            </button>
          </div>
        </dialog>
      )}
      <div className="editor-body">
        <div className="editor-toolbar">
          <div
            className="editor-tool-group"
            role="group"
            aria-label="Editor history"
          >
            <IconButton
              label="Undo"
              icon="undo"
              disabled={disabled || processing || !history.past.length}
              onClick={() => setHistory(undoHistory)}
            />
            <IconButton
              label="Redo"
              icon="redo"
              disabled={disabled || processing || !history.future.length}
              onClick={() => setHistory(redoHistory)}
            />
            <IconButton
              label="Save"
              title="Save to workspace (Ctrl+S)"
              icon="save"
              disabled={disabled || processing || !dirty || !validDraft}
              onClick={() => save()}
            />
          </div>
          <div
            className="editor-tool-group"
            role="group"
            aria-label="Page editing tools"
          >
            <button
              type="button"
              title="Restore this page to the original"
              disabled={disabled || processing}
              onClick={() => setRestorePrompt(true)}
            >
              Restore original
            </button>
            <IconButton
              label="Rotate clockwise"
              icon="rotate"
              disabled={disabled || processing || draft.deleted}
              onClick={() =>
                setHistory((previous) =>
                  commitHistory(previous, {
                    ...previous.present,
                    rotation: (previous.present.rotation + 90) % 360,
                  }),
                )
              }
            />
            <IconButton
              label="Delete page"
              icon="delete"
              className="danger"
              disabled={disabled || processing || !canDelete || draft.deleted}
              onClick={() =>
                setHistory((previous) =>
                  commitHistory(previous, {
                    ...previous.present,
                    deleted: true,
                  }),
                )
              }
            />
          </div>
        </div>
        {draft.deleted ? (
          <p role="status" className="deleted-page-notice">
            This page will be deleted when you save. Use Undo to restore it.
          </p>
        ) : (
          <TextBoxEditor
            key={`${index}-${draft.rotation}-${restoreVersion}`}
            document={document}
            nativeImage={nativeImage}
            index={index}
            rotation={draft.rotation}
            texts={draft.texts}
            areas={draft.areas}
            redaction={draft.redaction}
            onRedact={redact}
            onProcessingChange={setProcessing}
            onAreasChange={updateAreas}
            disabled={disabled}
            onChange={updateTexts}
          />
        )}
        <footer className="editor-status muted">
          {saving && <Skeleton label="Saving changes" count={1} />}
          <details>
            <summary>
              Editing notes
              {!canDelete && ' ? Keep at least one page in the PDF'}
            </summary>
            <p>
              Save applies edits to the workspace; it does not overwrite your
              original file. Overlays, fills and movement are visual edits.
              Deleting a fresh selection rebuilds this page as a redacted image;
              originals and Undo history remain in memory.
            </p>
          </details>
        </footer>
      </div>
      <p className="sr-only" role="status">
        {saveStatus}
      </p>
    </dialog>
  );
}
