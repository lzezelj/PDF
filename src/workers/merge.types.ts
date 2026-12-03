import type { WorkspaceRequest } from '../pdf/processWorkspace';
export type MergeRequest = WorkspaceRequest;
export type MergeResponse =
  { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; message: string };
