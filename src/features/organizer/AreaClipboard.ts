import { createContext } from 'react';
import type { RefObject } from 'react';
import type { AreaOverlay } from '../../pdf/pagePlan';

export const AreaClipboard =
  createContext<RefObject<AreaOverlay | null> | null>(null);
