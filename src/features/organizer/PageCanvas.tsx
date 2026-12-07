import { Skeleton } from '../../shared/Skeleton';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import type { AreaOverlay, TextOverlay } from '../../pdf/pagePlan';
import { paintAreas } from '../../images/paintAreas';
import { paintText } from '../../images/paintText';
import { ensureEditorFont } from '../../fonts/editorFont';
const noAreas: AreaOverlay[] = [];
const noTexts: TextOverlay[] = [];

export function PageCanvas({
  document,
  index,
  rotation,
  maxDimension = 280,
  texts = noTexts,
  areas = noAreas,
  redaction,
  onPlace,
  onViewport,
  initialCanvas,
}: {
  document: PDFDocumentProxy;
  index: number;
  rotation: number;
  maxDimension?: number;
  texts?: TextOverlay[];
  areas?: AreaOverlay[];
  redaction?: AreaOverlay;
  initialCanvas?: HTMLCanvasElement;
  onPlace?: (x: number, y: number, rotation: number) => void;
  onViewport?: (viewport: ReturnType<PDFPageProxy['getViewport']>) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hasImage = useRef(false);
  const [loading, setLoading] = useState(!initialCanvas);
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    const target = canvas.current;
    if (target && initialCanvas && !hasImage.current && initialCanvas.width) {
      target.width = initialCanvas.width;
      target.height = initialCanvas.height;
      try {
        const context = target.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.drawImage(initialCanvas, 0, 0);
        hasImage.current = true;
        setLoading(false);
      } catch {
        setError(true);
      }
    }
  }, [initialCanvas]);
  const geometry = useRef<ReturnType<PDFPageProxy['getViewport']> | null>(null);
  useEffect(() => {
    let active = true;
    let render: RenderTask | undefined;
    let page: PDFPageProxy | undefined;
    const target = canvas.current;
    const staging = globalThis.document.createElement('canvas');
    setError(false);
    setLoading(!hasImage.current);
    const renderPage = async () => {
      page = await document.getPage(index + 1);
      if (!active || !target) return;
      const initial = page.getViewport({
        scale: 1,
        rotation: (page.rotate + rotation) % 360,
      });
      const viewport = page.getViewport({
        scale: maxDimension / Math.max(initial.width, initial.height),
        rotation: (page.rotate + rotation) % 360,
      });
      geometry.current = viewport;
      onViewport?.(page.getViewport({ scale: 1, rotation: viewport.rotation }));
      staging.width = Math.ceil(viewport.width);
      staging.height = Math.ceil(viewport.height);
      if (!redaction) {
        render = page.render({ canvas: staging, viewport });
        await render.promise;
      }
      if (texts.some((text) => text.text)) await ensureEditorFont();
      if (!active) return;
      const context = staging.getContext('2d');
      if (!context) throw new Error('Canvas rendering is unavailable.');
      if (context) {
        const t = viewport.transform;
        context.save();
        context.transform(t[0], t[1], t[2], t[3], t[4], t[5]);
        if (redaction) await paintAreas(context, [redaction]);
        paintText(context, texts);
        await paintAreas(context, areas);
        context.restore();
      }
      if (!active) return;
      target.width = staging.width;
      target.height = staging.height;
      const output = target.getContext('2d');
      if (!output) throw new Error('Canvas rendering is unavailable.');
      output.drawImage(staging, 0, 0);
      hasImage.current = true;
    };
    void renderPage()
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        staging.width = 0;
        staging.height = 0;
        if (active) setLoading(false);
        page?.cleanup();
      });
    return () => {
      active = false;
      render?.cancel();
      staging.width = 0;
      staging.height = 0;
    };
  }, [document, index, rotation, maxDimension, texts, areas, redaction]);
  return (
    <>
      {error && (
        <span role="alert">
          Could not render this page. Try another PDF or image.
        </span>
      )}
      {loading && (
        <span className="page-skeleton-overlay">
          <Skeleton label="Loading page preview" variant="page" />
        </span>
      )}
      <canvas
        style={{ visibility: !hasImage.current ? 'hidden' : 'visible' }}
        ref={canvas}
        aria-hidden={!onPlace}
        role={onPlace ? 'button' : undefined}
        tabIndex={onPlace ? 0 : undefined}
        aria-label={
          onPlace ? 'Place text on page; Enter places at centre' : undefined
        }
        onClick={(event) => {
          const viewport = geometry.current;
          if (!onPlace || !viewport) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const [x, y] = viewport.convertToPdfPoint(
            ((event.clientX - rect.left) * viewport.width) / rect.width,
            ((event.clientY - rect.top) * viewport.height) / rect.height,
          );
          onPlace(x, y, viewport.rotation);
        }}
        onKeyDown={(event) => {
          const viewport = geometry.current;
          if (
            onPlace &&
            viewport &&
            (event.key === 'Enter' || event.key === ' ')
          ) {
            event.preventDefault();
            const [x, y] = viewport.convertToPdfPoint(
              viewport.width / 2,
              viewport.height / 2,
            );
            onPlace(x, y, viewport.rotation);
          }
        }}
      />
    </>
  );
}
