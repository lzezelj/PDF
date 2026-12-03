import type { TextOverlay } from './pagePlan';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

// Deltas are in the text box's own right/down axes. Keep the opposite
// edge anchored, including when reflow imposes a minimum content height.
export function resizeTextBox(
  overlay: TextOverlay,
  dx: number,
  dy: number,
  handle: ResizeHandle,
  layout: (overlay: TextOverlay) => TextOverlay,
): TextOverlay {
  const width = overlay.width ?? 120,
    height = overlay.height ?? overlay.size * 1.2;
  const next = layout({
    ...overlay,
    width: Math.max(
      24,
      width + (handle.includes('w') ? -dx : handle.includes('e') ? dx : 0),
    ),
    height: Math.max(
      overlay.size * 1.2,
      height + (handle.includes('n') ? -dy : handle.includes('s') ? dy : 0),
    ),
  });
  const left = handle.includes('w') ? width - next.width! : 0;
  const top = handle.includes('n') ? height - next.height! : 0;
  const angle = ((overlay.rotation ?? 0) * Math.PI) / 180;
  return {
    ...next,
    x: overlay.x + Math.cos(angle) * left + Math.sin(angle) * top,
    y: overlay.y + Math.sin(angle) * left - Math.cos(angle) * top,
  };
}
