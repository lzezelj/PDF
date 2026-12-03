import { processPages } from '../pdf/pageOperations';
import type { PageRequest } from '../pdf/pageOperations';
import type { PdfOutput } from '../pdf/splitPdf';
import { processWorkspace } from '../pdf/processWorkspace';
import type { WorkspaceRequest } from '../pdf/processWorkspace';

export type SplitResponse =
  { ok: true; outputs: PdfOutput[] } | { ok: false; error: string };
self.onmessage = async (
  event: MessageEvent<PageRequest | WorkspaceRequest>,
) => {
  try {
    const outputs = await ('documents' in event.data
      ? processWorkspace(event.data)
      : processPages(event.data));
    const response: SplitResponse = { ok: true, outputs };
    self.postMessage(response, {
      transfer: outputs.map(({ bytes }) => bytes.buffer),
    });
  } catch (error) {
    const response: SplitResponse = {
      ok: false,
      error:
        error instanceof Error ? error.message : 'Could not process this PDF.',
    };
    self.postMessage(response);
  }
};
