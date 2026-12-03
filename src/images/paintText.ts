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
    context.font = `${text.size}px "Toolkit Liberation Sans"`;
    context.fillStyle = text.color;
    (text.lines ?? text.text.split('\n')).forEach((line, index) =>
      context.fillText(line, 0, index * text.size * 1.2),
    );
    context.restore();
  }
}
