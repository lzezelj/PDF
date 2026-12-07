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
    typeof overlay.text === 'string' &&
    (overlay.spans === undefined ||
      (Array.isArray(overlay.spans) &&
        overlay.spans.length <= 1000 &&
        overlay.spans.every(
          (span, index) =>
            Number.isInteger(span.start) &&
            Number.isInteger(span.end) &&
            span.start >= 0 &&
            span.end > span.start &&
            span.end <= overlay.text.length &&
            (index === 0 || span.start >= overlay.spans![index - 1].end) &&
            span.style &&
            typeof span.style === 'object' &&
            Object.keys(span.style).every((key) =>
              ['size', 'color', 'bold', 'italic', 'underline'].includes(key),
            ) &&
            (span.style.size === undefined ||
              (Number.isFinite(span.style.size) &&
                span.style.size >= 8 &&
                span.style.size <= 144)) &&
            (span.style.color === undefined ||
              /^#[0-9a-f]{6}$/i.test(span.style.color)) &&
            [span.style.bold, span.style.italic, span.style.underline].every(
              (value) => value === undefined || typeof value === 'boolean',
            ),
        ))) &&
    [overlay.bold, overlay.italic, overlay.underline].every(
      (value) => value === undefined || typeof value === 'boolean',
    ) &&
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
