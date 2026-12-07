export function createProcessingGuard() {
  let owner: symbol | null = null;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  return {
    isBusy: () => owner !== null,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    tryStart: (): (() => void) | null => {
      if (owner) return null;
      const token = Symbol();
      owner = token;
      notify();
      return () => {
        if (owner === token) {
          owner = null;
          notify();
        }
      };
    },
  };
}
