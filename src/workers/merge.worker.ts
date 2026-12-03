import { processWorkspace } from '../pdf/processWorkspace';
import type { MergeRequest, MergeResponse } from './merge.types';

self.onmessage = async (event: MessageEvent<MergeRequest>) => {
  try {
    const [output] = await processWorkspace(event.data);
    const bytes = output.bytes;
    const response: MergeResponse = { ok: true, bytes };
    self.postMessage(response, { transfer: [bytes.buffer] });
  } catch (error) {
    const response: MergeResponse = {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : 'Merging failed. Try fewer or smaller files.',
    };
    self.postMessage(response);
  }
};
