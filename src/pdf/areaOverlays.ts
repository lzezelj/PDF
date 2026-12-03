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
    [0, 90, 180, 270].includes(area.rotation) &&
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
