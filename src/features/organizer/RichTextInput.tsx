import { useLayoutEffect, useEffect, useRef } from 'react';
import type { TextOverlay } from '../../pdf/pagePlan';
import { styleAt, replaceText } from '../../pdf/richText';
export type TextRange = { start: number; end: number };
function selectionIn(root: HTMLElement): TextRange | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (
    !root.contains(range.startContainer) ||
    !root.contains(range.endContainer)
  )
    return null;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  const length = (part: Range) => {
    if (!root.querySelector('div,p,br')) return part.toString().length;
    const temporary = document.createElement('div');
    temporary.style.cssText =
      'position:fixed;left:-10000px;top:0;white-space:pre-wrap;visibility:hidden';
    temporary.setAttribute('aria-hidden', 'true');
    temporary.append(part.cloneContents());
    document.body.append(temporary);
    try {
      return temporary.innerText.length;
    } finally {
      temporary.remove();
    }
  };
  const start = length(prefix);
  prefix.setEnd(range.endContainer, range.endOffset);
  return { start, end: length(prefix) };
}
function restore(root: HTMLElement, selection: TextRange) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  let offset = 0;
  const range = document.createRange();
  let started = false;
  while ((node = walker.nextNode())) {
    const length = node.textContent?.length ?? 0;
    if (!started && selection.start <= offset + length) {
      range.setStart(node, Math.max(0, selection.start - offset));
      started = true;
    }
    if (started && selection.end <= offset + length) {
      range.setEnd(node, Math.max(0, selection.end - offset));
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      return;
    }
    offset += length;
  }
}
const signature = (text: TextOverlay) =>
  JSON.stringify([
    text.text,
    text.spans,
    text.size,
    text.color,
    text.bold,
    text.italic,
    text.underline,
  ]);
export function RichTextInput({
  overlay,
  label,
  disabled,
  focus,
  onFocus,
  onRange,
  onChange,
  onError,
}: {
  overlay: TextOverlay;
  label: string;
  disabled: boolean;
  focus: boolean;
  onFocus: () => void;
  onRange: (range: TextRange) => void;
  onChange: (text: TextOverlay) => void;
  onError: (message: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null),
    revision = useRef(''),
    focused = useRef(false);
  useLayoutEffect(() => {
    const element = root.current!;
    const next = signature(overlay);
    if (revision.current !== next) {
      const selection = selectionIn(element);
      element.replaceChildren();
      let index = 0;
      while (index < overlay.text.length) {
        const style = styleAt(overlay, index);
        let end = index + 1;
        while (
          end < overlay.text.length &&
          JSON.stringify(styleAt(overlay, end)) === JSON.stringify(style)
        )
          end++;
        const span = document.createElement('span');
        span.textContent = overlay.text.slice(index, end);
        Object.assign(span.style, {
          fontSize: `${style.size}px`,
          color: style.color,
          fontWeight: style.bold ? '700' : '400',
          fontStyle: style.italic ? 'italic' : 'normal',
          textDecoration: style.underline ? 'underline' : 'none',
        });
        element.append(span);
        index = end;
      }
      revision.current = next;
      if (selection) restore(element, selection);
    }
    if (focus && !focused.current) {
      focused.current = true;
      element.focus();
    }
  });
  useEffect(() => {
    const handle = () => {
      const value = root.current && selectionIn(root.current);
      if (value) onRange(value);
    };
    document.addEventListener('selectionchange', handle);
    return () => document.removeEventListener('selectionchange', handle);
  });
  return (
    <div
      ref={root}
      className="rich-text-input"
      role="textbox"
      aria-label={label}
      aria-multiline="true"
      aria-disabled={disabled}
      contentEditable={disabled ? false : 'plaintext-only'}
      suppressContentEditableWarning
      spellCheck={false}
      onFocus={onFocus}
      style={{
        fontFamily: 'Toolkit Liberation Sans',
        fontSize: overlay.size,
        color: overlay.color,
        fontWeight: overlay.bold ? 700 : 400,
        fontStyle: overlay.italic ? 'italic' : 'normal',
        textDecoration: Array.from(
          { length: Math.max(1, overlay.text.length) },
          (_, index) => styleAt(overlay, index).underline,
        ).every(Boolean)
          ? 'underline'
          : 'none',
        padding: overlay.padding ?? 0,
      }}
      onInput={(event) => {
        const value = event.currentTarget.innerText.replace(/\r\n/g, '\n');
        onError(
          value.length > 1000
            ? 'Text boxes support up to 1,000 characters. Extra text was not added.'
            : '',
        );
        const next = replaceText(overlay, value);
        revision.current = value === next.text ? signature(next) : '';
        onChange(next);
      }}
    />
  );
}
