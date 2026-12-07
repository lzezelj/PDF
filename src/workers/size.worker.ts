import { processWorkspace } from '../pdf/processWorkspace';
import type { WorkspaceRequest } from '../pdf/processWorkspace';
self.onmessage = async (event: MessageEvent<WorkspaceRequest>) => {
  try {
    const outputs = await processWorkspace(event.data);
    self.postMessage({ ok: true, size: outputs[0].bytes.byteLength });
  } catch {
    self.postMessage({ ok: false });
  }
};
