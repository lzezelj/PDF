import type { AreaPoint } from '../pdf/pagePlan';

// Replace every touched pixel outright, including antialiased boundary pixels.
export async function redactPixels(
  bitmap: ImageBitmap,
  points: AreaPoint[],
  color: string,
): Promise<ArrayBuffer> {
  if (
    !/^#[0-9a-f]{6}$/i.test(color) ||
    points.length < 3 ||
    points.length > 4096 ||
    points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
  )
    throw new Error('Invalid redaction mask.');
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
    context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  const left = Math.max(0, Math.floor(Math.min(...points.map((p) => p.x))) - 1),
    top = Math.max(0, Math.floor(Math.min(...points.map((p) => p.y))) - 1);
  const right = Math.min(
      bitmap.width,
      Math.ceil(Math.max(...points.map((p) => p.x))) + 1,
    ),
    bottom = Math.min(
      bitmap.height,
      Math.ceil(Math.max(...points.map((p) => p.y))) + 1,
    );
  if (right <= left || bottom <= top)
    throw new Error('The selected area is outside this page.');
  const mask = new OffscreenCanvas(right - left, bottom - top),
    pen = mask.getContext('2d')!;
  try {
    pen.beginPath();
    points.forEach((p, i) =>
      i ? pen.lineTo(p.x - left, p.y - top) : pen.moveTo(p.x - left, p.y - top),
    );
    pen.closePath();
    pen.fill();
    const coverage = pen.getImageData(0, 0, mask.width, mask.height).data,
      pixels = context.getImageData(left, top, mask.width, mask.height),
      hex = Number.parseInt(color.slice(1), 16);
    for (let i = 0; i < coverage.length; i += 4)
      if (coverage[i + 3] > 0) {
        pixels.data[i] = hex >> 16;
        pixels.data[i + 1] = (hex >> 8) & 255;
        pixels.data[i + 2] = hex & 255;
        pixels.data[i + 3] = 255;
      }
    context.putImageData(pixels, left, top);
    return await (
      await canvas.convertToBlob({ type: 'image/png' })
    ).arrayBuffer();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    mask.width = 0;
    mask.height = 0;
  }
}
