import type { EditorFontBytes, FontStyle } from './fontTypes';
export const editorFontFamily = 'Toolkit Liberation Sans';
let bytes: Promise<Record<FontStyle, Uint8Array<ArrayBuffer>>> | undefined;
let ready: Promise<void> | undefined;
const files = {
  regular: 'Regular',
  bold: 'Bold',
  italic: 'Italic',
  boldItalic: 'BoldItalic',
} as const;
export function getEditorFontBytes() {
  bytes ??= Promise.all(
    Object.entries(files).map(async ([style, name]) => {
      const response = await fetch(
        `${import.meta.env.BASE_URL}fonts/LiberationSans-${name}.ttf`,
      );
      if (!response.ok)
        throw new Error('Could not load the local Liberation Sans fonts.');
      return [style, new Uint8Array(await response.arrayBuffer())] as const;
    }),
  )
    .then(
      (entries) =>
        Object.fromEntries(entries) as Record<
          FontStyle,
          Uint8Array<ArrayBuffer>
        >,
    )
    .catch((error) => {
      bytes = undefined;
      throw error;
    });
  return bytes;
}
export function ensureEditorFont(fontBytes?: EditorFontBytes) {
  ready ??= (async () => {
    const data = fontBytes ?? (await getEditorFontBytes());
    const variants = data instanceof Uint8Array ? { regular: data } : data;
    const registry =
      typeof document === 'undefined'
        ? (globalThis as unknown as { fonts: FontFaceSet }).fonts
        : document.fonts;
    for (const [style, content] of Object.entries(variants)) {
      const face = new FontFace(editorFontFamily, content, {
        weight: style.includes('bold') ? '700' : '400',
        style:
          style === 'italic' || style === 'boldItalic' ? 'italic' : 'normal',
      });
      await face.load();
      registry.add(face);
    }
  })().catch((error) => {
    ready = undefined;
    throw error;
  });
  return ready;
}
