export const editorFontFamily = 'Toolkit Liberation Sans';
let bytes: Promise<Uint8Array<ArrayBuffer>> | undefined;
let ready: Promise<void> | undefined;
export function getEditorFontBytes() {
  bytes ??= fetch(`${import.meta.env.BASE_URL}fonts/LiberationSans-Regular.ttf`)
    .then(async (response) => {
      if (!response.ok)
        throw new Error('Could not load the local Liberation Sans font.');
      return new Uint8Array(await response.arrayBuffer());
    })
    .catch((error) => {
      bytes = undefined;
      throw error;
    });
  return bytes;
}
export function ensureEditorFont(fontBytes?: Uint8Array<ArrayBuffer>) {
  ready ??= (async () => {
    const data = fontBytes ?? (await getEditorFontBytes());
    const face = new FontFace(editorFontFamily, data);
    await face.load();
    const registry =
      typeof document === 'undefined'
        ? (globalThis as unknown as { fonts: FontFaceSet }).fonts
        : document.fonts;
    registry.add(face);
  })().catch((error) => {
    ready = undefined;
    throw error;
  });
  return ready;
}
