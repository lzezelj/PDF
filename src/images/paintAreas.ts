import type { AreaOverlay } from '../pdf/pagePlan';
import { validArea } from '../pdf/areaOverlays';

export async function paintAreas(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  areas: AreaOverlay[],
) {
  for (const area of areas) {
    if (!validArea(area)) throw new Error('Invalid visual area edit.');
    context.save();
    try {
      if (area.image) {
        const bitmap = await createImageBitmap(area.image);
        try {
          context.translate(area.x, area.y);
          context.rotate((area.rotation * Math.PI) / 180);
          context.scale(1, -1);
          context.drawImage(bitmap, 0, -area.height, area.width, area.height);
        } finally {
          bitmap.close();
        }
      } else {
        context.fillStyle = area.color;
        context.beginPath();
        area.points.forEach((point, index) => {
          if (index === 0) context.moveTo(point.x, point.y);
          else context.lineTo(point.x, point.y);
        });
        context.closePath();
        context.fill();
      }
    } finally {
      context.restore();
    }
  }
}
