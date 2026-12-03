import type { TextOverlay } from './pagePlan';

export const normaliseAngle = (angle: number) => ((angle % 360) + 360) % 360;
export function snapTextAngle(angle: number, tolerance = 5): number {
  const normal = normaliseAngle(angle);
  const closest = Math.round(normal / 45) * 45;
  return normaliseAngle(
    Math.abs(normal - closest) <= tolerance
      ? closest
      : Math.round(normal * 10) / 10,
  );
}
export function textBoxCentre(overlay: TextOverlay) {
  const padding = overlay.padding ?? 0;
  const x = (overlay.width ?? 120) / 2 - padding;
  const y =
    overlay.size * 0.95 + padding - (overlay.height ?? overlay.size * 1.2) / 2;
  const angle = ((overlay.rotation ?? 0) * Math.PI) / 180;
  return {
    x: overlay.x + Math.cos(angle) * x - Math.sin(angle) * y,
    y: overlay.y + Math.sin(angle) * x + Math.cos(angle) * y,
  };
}
export function rotateTextBox(
  overlay: TextOverlay,
  rotation: number,
): TextOverlay {
  const centre = textBoxCentre(overlay);
  const next = { ...overlay, rotation: normaliseAngle(rotation) };
  const moved = textBoxCentre(next);
  return {
    ...next,
    x: next.x + centre.x - moved.x,
    y: next.y + centre.y - moved.y,
  };
}
