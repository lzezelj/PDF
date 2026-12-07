export type TextStyle = {
  size: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
};
export type TextSpan = {
  start: number;
  end: number;
  style: Partial<TextStyle>;
};
export type TextOverlay = {
  id: string;
  text: string;
  spans?: TextSpan[];
  x: number;
  y: number;
  size: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  rotation?: number;
  width?: number;
  height?: number;
  lines?: string[];
  padding?: number;
};
export type PageEdits = {
  deleted: number[];
  rotations: Record<number, number>;
  order?: number[];
  texts?: Record<number, TextOverlay[]>;
  areas?: Record<number, AreaOverlay[]>;
  redactions?: Record<number, AreaOverlay>;
};
export type AreaPoint = { x: number; y: number };
// PNG Blobs are immutable, shared references. History copies only these records.
export type AreaOverlay = {
  id: string;
  points: AreaPoint[];
  color: string;
  image?: Blob;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};
export const emptyEdits: PageEdits = { deleted: [], rotations: {} };

export function getPageOrder(count: number, edits: PageEdits): number[] {
  const order =
    edits.order ?? Array.from({ length: count }, (_, index) => index);
  if (
    order.length !== count ||
    new Set(order).size !== count ||
    order.some(
      (index) => !Number.isInteger(index) || index < 0 || index >= count,
    )
  ) {
    throw new Error('Invalid page order.');
  }
  return order.filter((index) => !edits.deleted.includes(index));
}
