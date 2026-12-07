import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { createProcessingGuard } from './processingGuard';

const Processing = createContext<ReturnType<
  typeof createProcessingGuard
> | null>(null);
export function ProcessingProvider({ children }: { children: ReactNode }) {
  const [guard] = useState(createProcessingGuard);
  return <Processing.Provider value={guard}>{children}</Processing.Provider>;
}
export function useProcessingGuard() {
  const guard = useContext(Processing);
  if (!guard) throw new Error('Missing processing provider.');
  const busy = useSyncExternalStore(guard.subscribe, guard.isBusy);
  return { busy, tryStart: guard.tryStart, isBusy: guard.isBusy };
}
