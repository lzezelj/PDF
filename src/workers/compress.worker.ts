import { compressWorkspace } from '../pdf/compression';
import type { CompressionRequest, CompressionResult } from '../pdf/compression';
export type CompressionResponse =
  | { type: 'progress'; message: string }
  | { type: 'done'; result: CompressionResult }
  | { type: 'error'; message: string };
self.onmessage = async (event: MessageEvent<CompressionRequest>) => {
  try {
    const result = await compressWorkspace(event.data, (message) =>
      self.postMessage({
        type: 'progress',
        message,
      } satisfies CompressionResponse),
    );
    self.postMessage({ type: 'done', result } satisfies CompressionResponse, {
      transfer: [result.bytes.buffer],
    });
  } catch (error) {
    self.postMessage({
      type: 'error',
      message:
        error instanceof Error ? error.message : 'Could not compress this PDF.',
    } satisfies CompressionResponse);
  }
};
