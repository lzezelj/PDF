import type { WorkspaceDocument, WorkspacePlan } from './workspacePlan';
export function editedSizeKey(
  document: WorkspaceDocument,
  plan: WorkspacePlan,
): string | null {
  if ((document.kind ?? 'pdf') !== 'pdf') return null;
  const edits = plan.edits[document.id],
    order = plan.order.filter((page) => page.documentId === document.id);
  const modified =
    edits &&
    (edits.deleted.length ||
      Object.values(edits.rotations).some(Boolean) ||
      Object.values(edits.texts ?? {}).some((texts) =>
        texts.some((text) => text.text),
      ) ||
      Object.values(edits.areas ?? {}).some((areas) => areas.length) ||
      Object.keys(edits.redactions ?? {}).length);
  if (
    !modified &&
    !document.originalFile &&
    order.every((page, index) => page.index === index)
  )
    return null;
  return JSON.stringify([document.id, edits, order]);
}
