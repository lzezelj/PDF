import { emptyEdits, getPageOrder } from './pagePlan.ts';
import type { PageEdits } from './pagePlan';
import type { History } from '../shared/history';

export type WorkspaceDocument = {
  id: string;
  file: File;
  pages: number;
  firstPageNumber?: number;
  pageNumbers?: number[];
  originalFile?: File;
  originalPages?: number;
  source?: File;
  kind?: 'pdf' | 'jpg' | 'png';
};
export type PageReference = { documentId: string; index: number };
export type WorkspacePlan = {
  edits: Record<string, PageEdits>;
  order: PageReference[];
};
export const emptyWorkspace: WorkspacePlan = { edits: {}, order: [] };
export const pageKey = (page: PageReference) =>
  `${page.documentId}:${page.index}`;

export function reconcileWorkspace(
  plan: WorkspacePlan,
  documents: WorkspaceDocument[],
): WorkspacePlan {
  const byId = new Map(documents.map((document) => [document.id, document]));
  const order = plan.order.filter((page) => {
    const document = byId.get(page.documentId);
    return document && page.index >= 0 && page.index < document.pages;
  });
  const existing = new Set(order.map(pageKey));
  for (const document of documents) {
    const indices =
      plan.edits[document.id]?.order ??
      Array.from({ length: document.pages }, (_, index) => index);
    for (const index of indices) {
      const page = { documentId: document.id, index };
      if (!existing.has(pageKey(page))) {
        order.push(page);
        existing.add(pageKey(page));
      }
    }
  }
  const edits = Object.fromEntries(
    documents
      .filter(({ id }) => plan.edits[id])
      .map(({ id }) => [id, plan.edits[id]]),
  );
  return { edits, order };
}

// Import/removal is not a page edit: update every snapshot so Undo cannot lose new
// documents or resurrect removed documents. Snapshots contain metadata only.
export function reconcileWorkspaceHistory(
  history: History<WorkspacePlan>,
  documents: WorkspaceDocument[],
): History<WorkspacePlan> {
  return {
    past: history.past.map((plan) => reconcileWorkspace(plan, documents)),
    present: reconcileWorkspace(history.present, documents),
    future: history.future.map((plan) => reconcileWorkspace(plan, documents)),
  };
}

export function visiblePages(
  plan: WorkspacePlan,
  documentId = '',
): PageReference[] {
  return plan.order.filter(
    (page) =>
      (!documentId || page.documentId === documentId) &&
      !plan.edits[page.documentId]?.deleted.includes(page.index),
  );
}

export function reorderVisiblePages(
  plan: WorkspacePlan,
  pages: PageReference[],
): WorkspacePlan {
  const keys = new Set(pages.map(pageKey));
  let position = 0;
  return {
    ...plan,
    order: plan.order.map((page) =>
      keys.has(pageKey(page)) ? pages[position++] : page,
    ),
  };
}

export function validateWorkspace(
  plan: WorkspacePlan,
  documents: WorkspaceDocument[],
): void {
  const expected = new Set(
    documents.flatMap((document) =>
      Array.from({ length: document.pages }, (_, index) =>
        pageKey({ documentId: document.id, index }),
      ),
    ),
  );
  if (
    new Set(documents.map(({ id }) => id)).size !== documents.length ||
    plan.order.length !== expected.size ||
    new Set(plan.order.map(pageKey)).size !== expected.size ||
    plan.order.some((page) => !expected.has(pageKey(page)))
  )
    throw new Error('Invalid combined page order.');
  for (const document of documents) {
    const edits = plan.edits[document.id] ?? emptyEdits;
    getPageOrder(document.pages, edits);
    if (
      edits.deleted.some(
        (index) =>
          !Number.isInteger(index) || index < 0 || index >= document.pages,
      )
    )
      throw new Error('Invalid deleted page.');
  }
}

export function restoreDocument(
  plan: WorkspacePlan,
  documentId: string,
  originalPages?: number,
): WorkspacePlan {
  const edits = { ...plan.edits };
  delete edits[documentId];
  if (originalPages !== undefined)
    edits[documentId] = {
      rotations: {},
      deleted: plan.order
        .filter(
          (page) =>
            page.documentId === documentId && page.index >= originalPages,
        )
        .map((page) => page.index),
    };
  let index = 0;
  const order = plan.order.map((page) =>
    page.documentId === documentId ? { documentId, index: index++ } : page,
  );
  return { ...plan, edits, order };
}
