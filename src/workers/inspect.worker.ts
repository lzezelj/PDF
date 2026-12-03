import { inspectPdf } from '../pdf/inspectPdf';

export type InspectionResult =
  { pages: number; error: null } | { pages: null; error: string };

self.onmessage = async (event: MessageEvent<File>) => {
  let result: InspectionResult;
  try {
    result = { pages: await inspectPdf(event.data), error: null };
  } catch (error) {
    result = {
      pages: null,
      error: error instanceof Error ? error.message : 'Could not read PDF.',
    };
  }
  self.postMessage(result);
};
