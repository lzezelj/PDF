import { textRuns } from '../pdf/richText';
import { canvasFont } from '../fonts/fontTypes';
import type { TextOverlay } from '../pdf/pagePlan';
import { validTextOverlay } from '../pdf/textOverlays';

// The caller establishes the page's PDF coordinate transform first.
export function paintText(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  texts: TextOverlay[],
) {
  for (const text of texts) {
    if (!validTextOverlay(text)) continue;
    context.save();
    context.translate(text.x, text.y);
    context.rotate(((text.rotation ?? 0) * Math.PI) / 180);
    context.scale(1, -1);
    const runs = textRuns(text, (value, style) => {
      context.font = canvasFont(style);
      return context.measureText(value).width;
    });
    for (const run of runs) {
      context.font = canvasFont(run.style);
      context.fillStyle = run.style.color;
      context.fillText(run.text, run.x, run.y);
      if (run.style.underline && run.text)
        context.fillRect(
          run.x,
          run.y + run.style.size * 0.12,
          context.measureText(run.text).width,
          Math.max(0.5, run.style.size / 16),
        );
    }
    context.restore();
  }
}
