import { useEffect, useRef, useState } from 'react';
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
}: {
  document: PDFDocumentProxy;
  index: number;
  rotation: number;
  maxDimension?: number;
  texts?: TextOverlay[];
  areas?: AreaOverlay[];
  redaction?: AreaOverlay;
  onPlace?: (x: number, y: number, rotation: number) => void;
  onViewport?: (viewport: ReturnType<PDFPageProxy['getViewport']>) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  const geometry = useRef<ReturnType<PDFPageProxy['getViewport']> | null>(null);
  useEffect(() => {
    let active = true;
    let render: RenderTask | undefined;
    let page: PDFPageProxy | undefined;
    const target = canvas.current;
    setError(false);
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
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      if (!redaction) {
        render = page.render({ canvas: target, viewport });
        await render.promise;
      }
      if (texts.some((text) => text.text)) await ensureEditorFont();
      if (!active) return;
      const context = target.getContext('2d');
      if (context) {
        const t = viewport.transform;
        context.save();
        context.transform(t[0], t[1], t[2], t[3], t[4], t[5]);
        if (redaction) await paintAreas(context, [redaction]);
        paintText(context, texts);
        await paintAreas(context, areas);
        context.restore();
      }
    };
    void renderPage()
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        page?.cleanup();
      });
    return () => {
      active = false;
      render?.cancel();
      if (target) {
        target.width = 0;
        target.height = 0;
      }
    };
  }, [document, index, rotation, maxDimension, texts, areas, redaction]);
  return error ? (
    <span>Preview unavailable</span>
  ) : (
    <canvas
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
  );
}
