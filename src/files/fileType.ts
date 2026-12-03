export type SourceKind = 'pdf' | 'jpg' | 'png';

export async function detectFileType(file: File): Promise<SourceKind> {
  if (!file.size) throw new Error('This file is empty.');
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const startsWith = (signature: number[]) =>
    signature.every((byte, i) => bytes[i] === byte);
  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return 'pdf';
  if (startsWith([137, 80, 78, 71, 13, 10, 26, 10])) return 'png';
  if (startsWith([255, 216, 255])) return 'jpg';
  throw new Error('Unsupported or unreadable file. Choose a PDF, JPG or PNG.');
}
