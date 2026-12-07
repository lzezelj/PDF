export type FontStyle = 'regular' | 'bold' | 'italic' | 'boldItalic';
export type EditorFontBytes =
  Uint8Array<ArrayBuffer> | Record<FontStyle, Uint8Array<ArrayBuffer>>;
export const fontStyle = (text: {
  bold?: boolean;
  italic?: boolean;
}): FontStyle =>
  text.bold
    ? text.italic
      ? 'boldItalic'
      : 'bold'
    : text.italic
      ? 'italic'
      : 'regular';
export const canvasFont = (text: {
  size: number;
  bold?: boolean;
  italic?: boolean;
}) =>
  `${text.italic ? 'italic ' : ''}${text.bold ? 'bold ' : ''}${text.size}px "Toolkit Liberation Sans"`;
