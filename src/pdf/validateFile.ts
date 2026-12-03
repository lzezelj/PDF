export async function validatePdfFile(file: File): Promise<string | null> {
  if (file.size === 0) return 'This file is empty.';

  try {
    // Read only the header; a parser will perform full validation before processing.
    const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    const signature = [0x25, 0x50, 0x44, 0x46, 0x2d];
    if (!signature.every((byte, index) => header[index] === byte)) {
      return 'This file does not start with a PDF header.';
    }
    return null;
  } catch {
    return 'This file could not be read. Try selecting it again.';
  }
}
