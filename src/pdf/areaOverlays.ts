import type { AreaOverlay } from './pagePlan';

export function validArea(area: AreaOverlay): boolean {
  return (
    typeof area.id === 'string' &&
    /^#[0-9a-f]{6}$/i.test(area.color) &&
    area.points.length >= 3 &&
    area.points.length <= 4096 &&
    area.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) &&
    [area.x, area.y, area.width, area.height, area.rotation].every(
      Number.isFinite,
    ) &&
    area.width > 0 &&
    area.height > 0 &&
    area.rotation >= 0 &&
    area.rotation < 360 &&
    (!area.image ||
      (area.image instanceof Blob && area.image.type === 'image/png'))
  );
}
export function moveArea(
  area: AreaOverlay,
  dx: number,
  dy: number,
): AreaOverlay {
  return {
    ...area,
    x: area.x + dx,
    y: area.y + dy,
    points: area.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
  };
}

export function orientArea(area: AreaOverlay, rotation: number): AreaOverlay {
  const angle = (area.rotation * Math.PI) / 180;
  const centre = {
    x:
      area.x +
      (Math.cos(angle) * area.width) / 2 -
      (Math.sin(angle) * area.height) / 2,
    y:
      area.y +
      (Math.sin(angle) * area.width) / 2 +
      (Math.cos(angle) * area.height) / 2,
  };
  const delta = ((rotation - area.rotation) * Math.PI) / 180,
    cos = Math.cos(delta),
    sin = Math.sin(delta);
  const rotate = (p: { x: number; y: number }) => ({
    x: centre.x + (p.x - centre.x) * cos - (p.y - centre.y) * sin,
    y: centre.y + (p.x - centre.x) * sin + (p.y - centre.y) * cos,
  });
  return {
    ...area,
    ...rotate(area),
    rotation,
    points: area.points.map(rotate),
  };
}

export type ImageHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
// Deltas use the image's own right/up axes. Keep the opposite corner/edge fixed.
export function resizeArea(
  area: AreaOverlay,
  dx: number,
  dy: number,
  handle: ImageHandle,
  lock = false,
): AreaOverlay {
  const minimum = 8;
  let width = Math.max(
    minimum,
    area.width + (handle.includes('e') ? dx : handle.includes('w') ? -dx : 0),
  );
  let height = Math.max(
    minimum,
    area.height + (handle.includes('n') ? dy : handle.includes('s') ? -dy : 0),
  );
  if (lock) {
    const horizontal = handle.includes('e') || handle.includes('w'),
      vertical = handle.includes('n') || handle.includes('s');
    const sx = width / area.width,
      sy = height / area.height;
    const scale = Math.max(
      minimum / area.width,
      minimum / area.height,
      horizontal && vertical
        ? Math.abs(sx - 1) > Math.abs(sy - 1)
          ? sx
          : sy
        : horizontal
          ? sx
          : sy,
    );
    width = area.width * scale;
    height = area.height * scale;
  }
  const left = handle.includes('w')
    ? area.width - width
    : handle.includes('e')
      ? 0
      : (area.width - width) / 2;
  const bottom = handle.includes('s')
    ? area.height - height
    : handle.includes('n')
      ? 0
      : (area.height - height) / 2;
  const angle = (area.rotation * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const x = area.x + cos * left - sin * bottom,
    y = area.y + sin * left + cos * bottom;
  const points = area.points.map((point) => {
    const px = point.x - area.x,
      py = point.y - area.y;
    const localX = ((cos * px + sin * py) * width) / area.width,
      localY = ((-sin * px + cos * py) * height) / area.height;
    return {
      x: x + cos * localX - sin * localY,
      y: y + sin * localX + cos * localY,
    };
  });
  return { ...area, x, y, width, height, points };
}
export function areaCentre(area: AreaOverlay) {
  const angle = (area.rotation * Math.PI) / 180;
  return {
    x:
      area.x +
      (Math.cos(angle) * area.width) / 2 -
      (Math.sin(angle) * area.height) / 2,
    y:
      area.y +
      (Math.sin(angle) * area.width) / 2 +
      (Math.cos(angle) * area.height) / 2,
  };
}
