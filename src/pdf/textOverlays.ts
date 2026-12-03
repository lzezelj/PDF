import type { TextOverlay } from './pagePlan';
import { fontCoverage } from '../fonts/coverage.ts';

export function textSupported(text: string): boolean {
  return (
    text.length <= 1000 &&
    Array.from(text).every(
      (character) =>
        character === '\n' ||
        (character.codePointAt(0)! >= 32 &&
          fontCoverage.has(character.codePointAt(0)!)),
    )
  );
}
export function validTextOverlay(overlay: TextOverlay): boolean {
  return (
    (overlay.padding === undefined ||
      (Number.isFinite(overlay.padding) &&
        overlay.padding >= 0 &&
        overlay.padding <= 24)) &&
    typeof overlay.id === 'string' &&
    typeof overlay.text === 'string' &&
    textSupported(overlay.text) &&
    Number.isFinite(overlay.x) &&
    Number.isFinite(overlay.y) &&
    Number.isFinite(overlay.size) &&
    overlay.size >= 8 &&
    overlay.size <= 144 &&
    /^#[0-9a-f]{6}$/i.test(overlay.color) &&
    Number.isFinite(overlay.rotation ?? 0) &&
    (overlay.rotation ?? 0) >= 0 &&
    (overlay.rotation ?? 0) < 360 &&
    (overlay.width === undefined ||
      (Number.isFinite(overlay.width) && overlay.width >= 24)) &&
    (overlay.height === undefined ||
      (Number.isFinite(overlay.height) && overlay.height > 0)) &&
    (overlay.lines === undefined ||
      overlay.lines.every(
        (line) => textSupported(line) && !line.includes('\n'),
      ))
  );
}
