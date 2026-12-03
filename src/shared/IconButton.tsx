import { forwardRef } from 'react';
import type { ButtonHTMLAttributes } from 'react';

const paths = {
  rectangle: 'M3 4h18v16H3Z',
  freehand: 'M7 3c-7 1-7 10-3 15s16 5 17-2-2-14-6-13-3 8-8 0Z',
  sample: 'm16 3 5 5M14 5l5 5M16 7 4 19l-1 3 3-1L18 9',
  copy: 'M8 8h13v13H8ZM16 8V3H3v13h5',
  paste: 'M9 5H5v16h14V5h-4M9 3h6v5H9Z',
  close: 'M6 6l12 12M18 6 6 18',
  undo: 'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12',
  redo: 'm15 5 5 5-5 5M20 10H10a6 6 0 0 0 0 12',
  rotate: 'M20 7v5h-5M20 12a8 8 0 1 0-2 6',
  delete: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  text: 'M4 5V3h16v2M12 3v18M8 21h8',
  save: 'M5 3h12l4 4v14H3V3h2ZM7 3v6h10V3M7 21v-8h10v8',
  discard: 'M9 4H5v16h14v-4M13 3l8 8m0-8-8 8',
  edit: 'm15 4 5 5M4 20l5-1L21 7l-4-4L5 15l-1 5Z',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  resize: 'M5 19 19 5M11 5h8v8M5 11v8h8',
  zoomIn: 'M10 5v10M5 10h10M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  zoomOut: 'M5 10h10M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  fit: 'M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5M8 7h8v10H8Z',
} as const;
export type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="ui-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={paths[name]} />
    </svg>
  );
}
type Props = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'aria-label'
> & { label: string; icon: IconName };
export const IconButton = forwardRef<HTMLButtonElement, Props>(
  function IconButton({ label, icon, className = '', title, ...props }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        {...props}
        className={`ui-icon-button ${className}`}
        aria-label={label}
        title={title ?? label}
      >
        <Icon name={icon} />
      </button>
    );
  },
);
