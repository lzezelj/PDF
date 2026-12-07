import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

export function useUndoRedoShortcuts(
  root: RefObject<HTMLElement | null>,
  undo: () => void,
  redo: () => void,
  disabled: boolean,
  listenDocument = false,
) {
  const latest = useRef({ undo, redo, disabled });
  latest.current = { undo, redo, disabled };
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.defaultPrevented ||
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target.isContentEditable
      )
        return;
      const ownDialog = element.closest('dialog');
      const topDialog = Array.from(
        document.querySelectorAll('dialog[open]'),
      ).at(-1);
      if (ownDialog ? topDialog !== ownDialog : !!topDialog) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      event.stopPropagation();
      if (latest.current.disabled) return;
      if (key === 'y' || event.shiftKey) latest.current.redo();
      else latest.current.undo();
    };
    const target = listenDocument ? document : element;
    target.addEventListener('keydown', keydown as EventListener);
    return () =>
      target.removeEventListener('keydown', keydown as EventListener);
  }, [root, listenDocument]);
}
