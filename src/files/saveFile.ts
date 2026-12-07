export type SaveOutcome = 'saved' | 'download-started';
export type SaveTarget = {
  write: (blob: Blob, url: string, signal: AbortSignal) => Promise<SaveOutcome>;
};
type Writable = {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
};
type PickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<{ createWritable: () => Promise<Writable> }>;
};
export const hasSavePicker = () =>
  typeof (window as PickerWindow).showSaveFilePicker === 'function';
export async function chooseSave(name: string): Promise<SaveTarget | null> {
  const extension = name.split('.').at(-1)?.toLowerCase() ?? 'pdf';
  const mime =
    extension === 'jpg'
      ? 'image/jpeg'
      : extension === 'png'
        ? 'image/png'
        : 'application/pdf';
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker.call(window, {
        suggestedName: name,
        types: [
          {
            description: extension.toUpperCase(),
            accept: { [mime]: [`.${extension}`] },
          },
        ],
      });
      return {
        async write(blob, _url, signal) {
          signal.throwIfAborted();
          const stream = await handle.createWritable();
          const abort = () => {
            void stream.abort().catch(() => {});
          };
          signal.addEventListener('abort', abort, { once: true });
          try {
            signal.throwIfAborted();
            await stream.write(blob);
            signal.throwIfAborted();
            await stream.close();
            return 'saved';
          } catch (error) {
            await stream.abort().catch(() => {});
            throw error;
          } finally {
            signal.removeEventListener('abort', abort);
          }
        },
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return null;
      if (!(
        error instanceof DOMException &&
        ['SecurityError', 'NotSupportedError'].includes(error.name)
      ))
        throw error;
    }
  }
  return {
    async write(_blob, url, signal) {
      signal.throwIfAborted();
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      return 'download-started';
    },
  };
}
