/// <reference lib="webworker" />
import { PDFDocument } from 'pdf-lib';
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async (
  event: MessageEvent<{ file: File; landscape: boolean }>,
) => {
  try {
    const pdf = await PDFDocument.load(await event.data.file.arrayBuffer());
    pdf.addPage(event.data.landscape ? [841.89, 595.28] : [595.28, 841.89]);
    const bytes = new Uint8Array(await pdf.save());
    scope.postMessage({ ok: true, bytes }, [bytes.buffer]);
  } catch {
    scope.postMessage({
      ok: false,
      error: 'Could not add a blank page to this document.',
    });
  }
};
