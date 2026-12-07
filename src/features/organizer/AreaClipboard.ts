import { createContext } from 'react';
import type { RefObject } from 'react';
import type { AreaOverlay } from '../../pdf/pagePlan';

export type CopiedArea = AreaOverlay & { viewRotation?: number };
export const AreaClipboard = createContext<RefObject<CopiedArea | null> | null>(
  null,
);
