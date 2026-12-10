import { useLoadingDelay } from '../../shared/useLoadingDelay';
import type { ImageHandle } from '../../pdf/areaOverlays';
import { snapTextAngle, normaliseAngle } from '../../pdf/textBoxRotation';
import { detectFileType } from '../../files/fileType';
import { useProcessingGuard } from '../../shared/ProcessingProvider';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { AreaOverlay, AreaPoint, TextOverlay } from '../../pdf/pagePlan';
import {
  moveArea,
  orientArea,
  resizeArea,
  areaCentre,
} from '../../pdf/areaOverlays';
import { imageTask } from '../../images/imageTask';
import { captureArea, renderSelectionSource } from '../../images/captureArea';
import { AreaClipboard } from './AreaClipboard';
import { ColourPicker } from './ColourPicker';
import { IconButton } from '../../shared/IconButton';

type Viewport = ReturnType<PDFPageProxy['getViewport']>;
type Props = {
  nativeImage: boolean;
  document: PDFDocumentProxy;
  index: number;
  rotation: number;
  viewport: Viewport | null;
  stage: RefObject<HTMLDivElement | null>;
  viewer: RefObject<HTMLDivElement | null>;
  texts: TextOverlay[];
  areas: AreaOverlay[];
  redaction?: AreaOverlay;
  onRedact: (base: AreaOverlay) => void;
  onBusyChange: (busy: boolean) => void;
  disabled: boolean;
  canSelectImage: boolean;
  onChange: (areas: AreaOverlay[]) => void;
  onActivate: () => void;
};
type Drag =
  | { kind: 'rectangle' | 'freehand'; points: AreaPoint[]; id: number }
  | {
      kind: 'move' | 'resize' | 'rotate';
      handle?: ImageHandle;
      start: AreaPoint;
      area: AreaOverlay;
      next: AreaOverlay;
      id: number;
    };
const toView = (viewport: Viewport, p: AreaPoint): AreaPoint => {
  const [x, y] = viewport.convertToViewportPoint(p.x, p.y);
  return { x, y };
};
function AreaImage({ area }: { area: AreaOverlay }) {
  const [url, setUrl] = useState('');
  const [imageReady, setImageReady] = useState(false);
  const slowImage = useLoadingDelay(!imageReady);
  useEffect(() => {
    if (!area.image) return;
    const next = URL.createObjectURL(area.image);
    setImageReady(false);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [area.image]);
  return (
    <>
      {!imageReady && slowImage && (
        <rect
          className="skeleton-svg"
          role="status"
          aria-label="Loading image"
          x="0"
          y={-area.height}
          width={area.width}
          height={area.height}
          transform={`translate(${area.x} ${area.y}) rotate(${area.rotation}) scale(1 -1)`}
        />
      )}
      {url && (
        <image
          onLoad={() => setImageReady(true)}
          onError={() => setImageReady(true)}
          href={url}
          x="0"
          y={-area.height}
          width={area.width}
          height={area.height}
          transform={`translate(${area.x} ${area.y}) rotate(${area.rotation}) scale(1 -1)`}
        />
      )}
    </>
  );
}
export function useAreaSelection(props: Props) {
  const guard = useProcessingGuard();
  const jobRelease = useRef<(() => void) | null>(null);
  const { viewport, stage, viewer, areas, onChange, disabled } = props;
  const latest = useRef(props);
  latest.current = props;
  const clipboard = useContext(AreaClipboard);
  const maskId = `selection-mask-${useId().replace(/:/g, '')}`;
  const [, refreshClipboard] = useState(0);
  const [mode, setMode] = useState<'rectangle' | 'freehand' | 'sample' | null>(
    null,
  );
  const [color, setColor] = useState('#ffffff');
  const [selected, setSelected] = useState<AreaOverlay | null>(null);
  const [preview, setPreview] = useState<AreaOverlay | null>(null);
  const [outline, setOutline] = useState<AreaPoint[]>([]);
  const [confirmRedact, setConfirmRedact] = useState(false);
  const redactPrompt = useRef<HTMLDialogElement>(null);
  const keepArea = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => props.onBusyChange(busy), [busy, props.onBusyChange]);
  const pointer = useRef<{ clientX: number; clientY: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const task = useRef<AbortController | null>(null);
  const generation = useRef(0);
  // Saved pieces track Undo/Redo; temporary, uncommitted selections remain local.
  const committed = useRef(false);
  useEffect(() => {
    if (!selected || !committed.current) return;
    const found = areas.find((a) => a.id === selected.id && a.image);
    setSelected(found ?? null);
  }, [areas]);
  function cancel() {
    jobRelease.current?.();
    jobRelease.current = null;
    generation.current++;
    task.current?.abort();
    task.current = null;
    drag.current = null;
    setPreview(null);
    setOutline([]);
    setBusy(false);
  }
  function clearSelection() {
    cancel();
    setSelected(null);
    setMode(null);
    committed.current = false;
  }
  function activate(next: typeof mode) {
    cancel();
    props.onActivate();
    setSelected(null);
    committed.current = false;
    setMode(mode === next ? null : next);
    setError('');
    stage.current?.focus({ preventScroll: true });
  }
  function point(event: { clientX: number; clientY: number }): AreaPoint {
    const rect = stage.current!.getBoundingClientRect(),
      vp = latest.current.viewport!;
    return {
      x: Math.max(
        0,
        Math.min(vp.width, ((event.clientX - rect.x) * vp.width) / rect.width),
      ),
      y: Math.max(
        0,
        Math.min(
          vp.height,
          ((event.clientY - rect.y) * vp.height) / rect.height,
        ),
      ),
    };
  }
  async function capture(points: AreaPoint[], sample?: AreaPoint) {
    const release = guard.tryStart();
    if (!release) return;
    jobRelease.current = release;
    const current = ++generation.current;
    const controller = new AbortController();
    task.current?.abort();
    task.current = controller;
    setBusy(true);
    setError('');
    let source: HTMLCanvasElement | undefined;
    try {
      const p = latest.current;
      source = await renderSelectionSource(
        p.document,
        p.index,
        p.rotation,
        p.texts,
        p.areas,
        controller.signal,
        p.redaction,
        p.nativeImage,
      );
      if (sample) {
        const data = source
          .getContext('2d')!
          .getImageData(
            Math.min(
              source.width - 1,
              Math.floor((sample.x * source.width) / p.viewport!.width),
            ),
            Math.min(
              source.height - 1,
              Math.floor((sample.y * source.height) / p.viewport!.height),
            ),
            1,
            1,
          ).data;
        if (current === generation.current) {
          setColor(
            '#' +
              Array.from(data.slice(0, 3))
                .map((v) => v.toString(16).padStart(2, '0'))
                .join(''),
          );
          setMode(null);
        }
      } else {
        const area = await captureArea(source, points, color, p.viewport!);
        controller.signal.throwIfAborted();
        if (current === generation.current) {
          setSelected(area);
          committed.current = false;
          setOutline([]);
        }
      }
    } catch (e) {
      if (!controller.signal.aborted && current === generation.current)
        setError(
          e instanceof Error ? e.message : 'Could not capture this area.',
        );
    } finally {
      if (source) {
        source.width = 0;
        source.height = 0;
      }
      release();
      if (jobRelease.current === release) jobRelease.current = null;
      if (current === generation.current) {
        setBusy(false);
        task.current = null;
      }
    }
  }
  function commitMove(original: AreaOverlay, next: AreaOverlay) {
    if (
      original.x === next.x &&
      original.y === next.y &&
      original.width === next.width &&
      original.height === next.height &&
      original.rotation === next.rotation
    )
      return;
    const current = latest.current.areas.filter((a) => a.id !== original.id);
    const cover = {
      ...original,
      id: crypto.randomUUID(),
      image: undefined,
      color,
    };
    const floating = latest.current.areas.some(
      (a) => a.id === original.id && a.image,
    );
    onChange(floating ? [...current, next] : [...current, cover, next]);
    setSelected(next);
    committed.current = true;
  }
  useEffect(() => {
    const element = redactPrompt.current;
    if (!confirmRedact || !element) return;
    const previous = globalThis.document.activeElement;
    element.showModal();
    keepArea.current?.focus();
    return () => {
      element.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, [confirmRedact]);
  async function redact() {
    if (!selected || !viewport || disabled || busy) return;
    const release = guard.tryStart();
    if (!release) return;
    jobRelease.current = release;
    setConfirmRedact(false);
    const current = ++generation.current,
      controller = new AbortController();
    task.current?.abort();
    task.current = controller;
    setBusy(true);
    setError('');
    let source: HTMLCanvasElement | undefined;
    try {
      const p = latest.current;
      source = await renderSelectionSource(
        p.document,
        p.index,
        p.rotation,
        p.texts,
        p.areas,
        controller.signal,
        p.redaction,
        p.nativeImage,
      );
      const points = selected.points.map((p) => {
        const v = toView(viewport, p);
        return {
          x: (v.x * source!.width) / viewport.width,
          y: (v.y * source!.height) / viewport.height,
        };
      });
      const bytes = await imageTask(
        {
          action: 'redact',
          bitmap: await createImageBitmap(source),
          points,
          color,
        },
        controller.signal,
      );
      const [x, y] = viewport.convertToPdfPoint(0, viewport.height);
      const base: AreaOverlay = {
        id: crypto.randomUUID(),
        image: new Blob([bytes], { type: 'image/png' }),
        color,
        x,
        y,
        width: viewport.width,
        height: viewport.height,
        rotation: viewport.rotation,
        points: [
          { x: 0, y: 0 },
          { x: viewport.width, y: 0 },
          { x: viewport.width, y: viewport.height },
          { x: 0, y: viewport.height },
        ].map((p) => {
          const [x, y] = viewport.convertToPdfPoint(p.x, p.y);
          return { x, y };
        }),
      };
      controller.signal.throwIfAborted();
      if (current === generation.current) {
        p.onRedact(base);
        setSelected(null);
        setMode(null);
        committed.current = false;
      }
    } catch (e) {
      if (!controller.signal.aborted && current === generation.current)
        setError(
          e instanceof Error
            ? e.message
            : 'Could not redact this area. No changes were saved.',
        );
    } finally {
      if (source) {
        source.width = 0;
        source.height = 0;
      }
      release();
      if (jobRelease.current === release) jobRelease.current = null;
      if (current === generation.current) {
        setBusy(false);
        task.current = null;
      }
    }
  }
  function erase() {
    if (!selected || busy || disabled) return;
    const floating = areas.some((a) => a.id === selected.id && a.image);
    if (floating) {
      onChange(areas.filter((a) => a.id !== selected.id));
      setSelected(null);
      committed.current = false;
    } else if (!props.redaction) setConfirmRedact(true);
    else void redact();
  }

  function fillSelection() {
    if (!selected || disabled || busy) return;
    onChange([
      ...areas,
      { ...selected, id: crypto.randomUUID(), image: undefined, color },
    ]);
    clearSelection();
  }
  function copy() {
    if (!selected?.image || !clipboard) return;
    clipboard.current = { ...selected, viewRotation: viewport?.rotation };
    refreshClipboard((value) => value + 1);
  }
  function paste(copied = clipboard?.current, importing = false) {
    if (!copied || !viewport || disabled || (busy && !importing)) return;
    const { viewRotation, ...image } = copied;
    const source = orientArea(
      image,
      normaliseAngle(
        copied.rotation + viewport.rotation - (viewRotation ?? copied.rotation),
      ),
    );
    props.onActivate();
    cancel();
    const rect = stage.current!.getBoundingClientRect(),
      view = viewer.current!.getBoundingClientRect();
    const left = Math.max(rect.left, view.left),
      right = Math.min(rect.right, view.right),
      top = Math.max(rect.top, view.top),
      bottom = Math.min(rect.bottom, view.bottom);
    const mouse = pointer.current;
    const target =
      mouse &&
      mouse.clientX >= left &&
      mouse.clientX <= right &&
      mouse.clientY >= top &&
      mouse.clientY <= bottom
        ? mouse
        : { clientX: (left + right) / 2, clientY: (top + bottom) / 2 };
    const p = point(target),
      visible = source.points.map((p) => toView(viewport, p));
    const centre = {
      x:
        (Math.min(...visible.map((p) => p.x)) +
          Math.max(...visible.map((p) => p.x))) /
        2,
      y:
        (Math.min(...visible.map((p) => p.y)) +
          Math.max(...visible.map((p) => p.y))) /
        2,
    };
    const [a, b] = viewport.convertToPdfPoint(p.x, p.y),
      [c, d] = viewport.convertToPdfPoint(centre.x, centre.y);
    const next = { ...moveArea(source, a - c, b - d), id: crypto.randomUUID() };
    onChange([...areas, next]);
    setSelected(next);
    committed.current = true;
    setMode(null);
    stage.current?.focus({ preventScroll: true });
  }
  const imageInput = useRef<HTMLInputElement>(null);
  async function insertImage(file: File) {
    if (!viewport || disabled || busy || confirmRedact) return;
    const release = guard.tryStart();
    if (!release) return;
    cancel();
    jobRelease.current = release;
    const controller = new AbortController();
    task.current = controller;
    const currentGeneration = generation.current;
    setBusy(true);
    setError('');
    try {
      const kind = await detectFileType(file);
      if (kind !== 'png' && kind !== 'jpg')
        throw new Error('Choose a PNG or JPG image.');
      const bytes = await imageTask(
        {
          action: 'encode',
          file,
          format: 'png',
          rotation: 0,
          background: '#ffffff',
        },
        controller.signal,
      );
      controller.signal.throwIfAborted();
      const image = new Blob([bytes], { type: 'image/png' });
      const bitmap = await createImageBitmap(image);
      const factor = Math.min(
        0.75,
        (viewport.width * 0.7) / bitmap.width,
        (viewport.height * 0.7) / bitmap.height,
      );
      const width = bitmap.width * factor,
        height = bitmap.height * factor;
      bitmap.close();
      controller.signal.throwIfAborted();
      if (currentGeneration !== generation.current) return;
      paste(
        {
          id: crypto.randomUUID(),
          image,
          color: '#ffffff',
          x: 0,
          y: 0,
          width,
          height,
          rotation: 0,
          points: [
            { x: 0, y: 0 },
            { x: width, y: 0 },
            { x: width, y: height },
            { x: 0, y: height },
          ],
        },
        true,
      );
    } catch (reason) {
      if (!controller.signal.aborted)
        setError(
          reason instanceof Error
            ? reason.message
            : 'Could not add this image.',
        );
    } finally {
      release();
      if (jobRelease.current === release) {
        jobRelease.current = null;
        task.current = null;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    const dialog = stage.current?.closest('dialog');
    if (!dialog) return;
    const handle = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        target.isContentEditable ||
        target.closest('input,textarea') ||
        disabled ||
        busy ||
        confirmRedact ||
        Array.from(globalThis.document.querySelectorAll('dialog[open]')).at(
          -1,
        ) !== dialog
      )
        return;
      const image = Array.from(event.clipboardData?.files ?? []).find((file) =>
        file.type.startsWith('image/'),
      );
      if (image) {
        event.preventDefault();
        event.stopPropagation();
        void insertImage(image);
      } else if (clipboard?.current) {
        event.preventDefault();
        event.stopPropagation();
        paste();
      }
    };
    dialog.addEventListener('paste', handle as EventListener);
    return () => dialog.removeEventListener('paste', handle as EventListener);
  });
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'mouse')
        pointer.current = { clientX: event.clientX, clientY: event.clientY };
    };
    const leave = () => {
      pointer.current = null;
    };
    globalThis.document.addEventListener('pointermove', move);
    globalThis.document.addEventListener('mouseleave', leave);
    window.addEventListener('blur', leave);
    return () => {
      globalThis.document.removeEventListener('pointermove', move);
      globalThis.document.removeEventListener('mouseleave', leave);
      window.removeEventListener('blur', leave);
    };
  }, []);
  useEffect(
    () => () => {
      task.current?.abort();
      jobRelease.current?.();
      jobRelease.current = null;
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    const element = stage.current;
    if (!element || !viewport) return;
    const start = (event: PointerEvent) => {
      if (
        !mode ||
        disabled ||
        busy ||
        confirmRedact ||
        event.button !== 0 ||
        event.ctrlKey
      )
        return;
      if (
        (event.target as Element).closest(
          '.area-border, .area-piece, .image-controls',
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const p = point(event);
      props.onActivate();
      if (mode === 'sample') {
        void capture([], p);
        return;
      }
      setSelected(null);
      committed.current = false;
      drag.current = { kind: mode, points: [p], id: event.pointerId };
      setOutline([p]);
      element.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      const current = drag.current;
      if (!current || event.pointerId !== current.id) return;
      event.preventDefault();
      event.stopPropagation();
      const p = point(event);
      if ('area' in current) {
        const [x, y] = viewport.convertToPdfPoint(p.x, p.y),
          [a, b] = viewport.convertToPdfPoint(current.start.x, current.start.y);
        if (current.kind === 'move')
          current.next = moveArea(current.area, x - a, y - b);
        else if (current.kind === 'resize') {
          const angle = (current.area.rotation * Math.PI) / 180,
            dx = x - a,
            dy = y - b;
          current.next = resizeArea(
            current.area,
            Math.cos(angle) * dx + Math.sin(angle) * dy,
            -Math.sin(angle) * dx + Math.cos(angle) * dy,
            current.handle!,
            event.ctrlKey,
          );
        } else {
          const centre = areaCentre(current.area);
          const delta =
            ((Math.atan2(y - centre.y, x - centre.x) -
              Math.atan2(b - centre.y, a - centre.x)) *
              180) /
            Math.PI;
          current.next = orientArea(
            current.area,
            snapTextAngle(current.area.rotation + delta),
          );
        }
        setPreview(current.next);
      } else if (current.kind === 'rectangle') {
        const first = current.points[0];
        current.points = [
          first,
          { x: p.x, y: first.y },
          p,
          { x: first.x, y: p.y },
        ];
        setOutline([...current.points]);
      } else {
        const last = current.points[current.points.length - 1];
        if (
          current.points.length < 4096 &&
          Math.hypot(p.x - last.x, p.y - last.y) > 1
        ) {
          current.points.push(p);
          setOutline([...current.points]);
        }
      }
    };
    const end = (event: PointerEvent) => {
      const current = drag.current;
      if (!current || event.pointerId !== current.id) return;
      event.preventDefault();
      event.stopPropagation();
      drag.current = null;
      if (element.hasPointerCapture(event.pointerId))
        element.releasePointerCapture(event.pointerId);
      if (event.type === 'pointercancel') {
        setPreview(null);
        setOutline([]);
        return;
      }
      if ('area' in current) {
        commitMove(current.area, current.next);
        setPreview(null);
      } else if (current.points.length >= 3) void capture(current.points);
      else setOutline([]);
    };
    element.addEventListener('pointerdown', start, true);
    element.addEventListener('pointermove', move, true);
    element.addEventListener('pointerup', end, true);
    element.addEventListener('pointercancel', end, true);
    return () => {
      element.removeEventListener('pointerdown', start, true);
      element.removeEventListener('pointermove', move, true);
      element.removeEventListener('pointerup', end, true);
      element.removeEventListener('pointercancel', end, true);
    };
  }, [viewport, mode, disabled, busy, areas, selected, color]);
  useEffect(() => {
    const dialog = viewer.current?.closest('dialog');
    if (!dialog) return;
    const key = (event: KeyboardEvent) => {
      if (
        Array.from(globalThis.document.querySelectorAll('dialog[open]')).at(
          -1,
        ) !== dialog
      )
        return;
      const target = event.target as HTMLElement;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target.isContentEditable ||
        disabled ||
        busy ||
        confirmRedact
      )
        return;
      if (
        mode === 'rectangle' &&
        target === stage.current &&
        !event.ctrlKey &&
        !event.metaKey &&
        ['Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(
          event.key,
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Enter') {
          const current = drag.current;
          if (current && current.kind === 'rectangle' && current.id === -1) {
            drag.current = null;
            void capture(current.points);
          } else if (viewport) {
            const first = { x: viewport.width / 4, y: viewport.height / 4 },
              end = { x: viewport.width / 2, y: viewport.height / 2 };
            const points = [
              first,
              { x: end.x, y: first.y },
              end,
              { x: first.x, y: end.y },
            ];
            drag.current = { kind: 'rectangle', points, id: -1 };
            setSelected(null);
            committed.current = false;
            setOutline(points);
          }
        } else {
          const current = drag.current;
          if (current?.kind === 'rectangle' && current.id === -1 && viewport) {
            const step = event.shiftKey ? 10 : 1,
              first = current.points[0],
              end = current.points[2];
            const x = Math.max(
              0,
              Math.min(
                viewport.width,
                end.x +
                  (event.key === 'ArrowLeft'
                    ? -step
                    : event.key === 'ArrowRight'
                      ? step
                      : 0),
              ),
            );
            const y = Math.max(
              0,
              Math.min(
                viewport.height,
                end.y +
                  (event.key === 'ArrowUp'
                    ? -step
                    : event.key === 'ArrowDown'
                      ? step
                      : 0),
              ),
            );
            current.points = [
              first,
              { x, y: first.y },
              { x, y },
              { x: first.x, y },
            ];
            setOutline([...current.points]);
          }
        }
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'c' &&
        selected
      ) {
        event.preventDefault();
        event.stopPropagation();
        copy();
      } else if (selected && ['Delete', 'Backspace'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        erase();
      } else if (event.key === 'Escape' && (selected || mode || drag.current)) {
        event.preventDefault();
        event.stopPropagation();
        clearSelection();
      }
    };
    dialog.addEventListener('keydown', key);
    return () => dialog.removeEventListener('keydown', key);
  });
  const actual =
    selected &&
    (committed.current
      ? (areas.find((a) => a.id === selected.id) ?? null)
      : selected);
  const shown = preview ?? actual;
  const selectionPoints =
    outline.length >= 3
      ? outline
      : shown && viewport
        ? shown.points.map((p) => toView(viewport, p))
        : [];
  const temporary =
    preview && selected
      ? [
          ...areas.filter((a) => a.id !== selected.id),
          ...(areas.some((a) => a.id === selected.id && a.image)
            ? []
            : [{ ...selected, image: undefined, color }]),
          preview,
        ]
      : areas;
  const tools = (
    <fieldset className="editor-control-group">
      <legend>Selection &amp; images</legend>
      <div
        className="editor-group-content"
        role="group"
        aria-label="Visual selection tools"
      >
        <input
          ref={imageInput}
          type="file"
          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
          aria-label="Image to add"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void insertImage(file);
          }}
        />
        <IconButton
          label="Add image"
          icon="image"
          disabled={disabled || busy || !viewport}
          onClick={() => imageInput.current?.click()}
        />
        <IconButton
          label="Rectangle selection"
          title="Rectangle selection: drag on the page, or focus the page and press Enter, arrows, Enter"
          icon="rectangle"
          aria-pressed={mode === 'rectangle'}
          disabled={disabled || busy || !viewport}
          onClick={() => activate('rectangle')}
        />
        <IconButton
          label="Freehand selection"
          icon="freehand"
          aria-pressed={mode === 'freehand'}
          disabled={disabled || busy || !viewport}
          onClick={() => activate('freehand')}
        />
        <ColourPicker
          value={color}
          label="Selection colour"
          disabled={disabled || busy}
          onChange={setColor}
        />
        <IconButton
          label="Sample selection colour from page"
          icon="sample"
          aria-pressed={mode === 'sample'}
          disabled={disabled || busy || !viewport}
          onClick={() => activate('sample')}
        />
        <IconButton
          label="Fill selection"
          title="Fill selection with the chosen colour (visual fill, not redaction)"
          icon="fill"
          disabled={disabled || busy || !actual}
          onClick={fillSelection}
        />
        <IconButton
          label="Copy selection"
          icon="copy"
          disabled={disabled || busy || !actual}
          onClick={copy}
        />
        <IconButton
          label="Paste selection"
          icon="paste"
          disabled={disabled || busy || !clipboard?.current}
          onClick={() => paste()}
        />
        {actual?.image && committed.current && (
          <label>
            Angle{' '}
            <input
              aria-label="Image rotation"
              type="number"
              step="45"
              value={
                Math.round(
                  normaliseAngle((viewport?.rotation ?? 0) - actual.rotation) *
                    10,
                ) / 10
              }
              disabled={disabled || busy}
              onChange={(event) => {
                if (
                  event.target.value.trim() &&
                  Number.isFinite(Number(event.target.value))
                )
                  commitMove(
                    actual,
                    orientArea(
                      actual,
                      normaliseAngle(
                        (viewport?.rotation ?? 0) - Number(event.target.value),
                      ),
                    ),
                  );
              }}
            />
          </label>
        )}
      </div>
    </fieldset>
  );
  const imageHandles = [
    ['nw', 'top left', 0, 1],
    ['n', 'top', 0.5, 1],
    ['ne', 'top right', 1, 1],
    ['e', 'right', 1, 0.5],
    ['se', 'bottom right', 1, 0],
    ['s', 'bottom', 0.5, 0],
    ['sw', 'bottom left', 0, 0],
    ['w', 'left', 0, 0.5],
  ] as const;
  const handleSize =
    viewport && stage.current
      ? (10 * viewport.width) / stage.current.getBoundingClientRect().width
      : 10;
  function startImageTransform(
    event: React.PointerEvent<SVGElement>,
    kind: 'resize' | 'rotate',
    handle?: ImageHandle,
  ) {
    if (
      !actual?.image ||
      !committed.current ||
      disabled ||
      busy ||
      event.button !== 0
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    props.onActivate();
    setMode(null);
    drag.current = {
      kind,
      handle,
      area: actual,
      next: actual,
      start: point(event),
      id: event.pointerId,
    };
    event.currentTarget.focus();
    stage.current?.setPointerCapture(event.pointerId);
  }
  function resizeByKeyboard(
    event: React.KeyboardEvent<SVGElement>,
    handle: ImageHandle,
  ) {
    if (
      !actual ||
      !viewport ||
      disabled ||
      busy ||
      !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 10 : 1;
    const [x, y] = viewport.convertToPdfPoint(
        event.key === 'ArrowLeft'
          ? -step
          : event.key === 'ArrowRight'
            ? step
            : 0,
        event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0,
      ),
      [a, b] = viewport.convertToPdfPoint(0, 0);
    const angle = (actual.rotation * Math.PI) / 180,
      dx = x - a,
      dy = y - b;
    commitMove(
      actual,
      resizeArea(
        actual,
        Math.cos(angle) * dx + Math.sin(angle) * dy,
        -Math.sin(angle) * dx + Math.cos(angle) * dy,
        handle,
        event.ctrlKey,
      ),
    );
  }
  const layer = viewport && (
    <svg
      className={`area-layer ${mode ? 'selecting-area' : ''}`}
      viewBox={`0 0 ${viewport.width} ${viewport.height}`}
      aria-label="Visual area edits"
    >
      <g transform={`matrix(${viewport.transform.join(' ')})`}>
        {temporary.map((area) =>
          area.image ? (
            <g
              className="area-piece"
              key={area.id}
              style={{ pointerEvents: props.canSelectImage ? 'auto' : 'none' }}
              onPointerDown={(event) => {
                if (disabled || busy || event.button !== 0 || event.ctrlKey)
                  return;
                event.preventDefault();
                event.stopPropagation();
                props.onActivate();
                setSelected(area);
                committed.current = true;
                setMode(null);
                stage.current?.focus({ preventScroll: true });
              }}
            >
              <AreaImage area={area} />
            </g>
          ) : (
            <polygon
              key={area.id}
              points={area.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill={area.color}
            />
          ),
        )}
      </g>
      {selectionPoints.length >= 3 && (
        <g aria-hidden="true" pointerEvents="none">
          <defs>
            <mask
              id={maskId}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width={viewport.width}
              height={viewport.height}
            >
              <rect
                width={viewport.width}
                height={viewport.height}
                fill="white"
              />
              <polygon
                points={selectionPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="black"
              />
            </mask>
          </defs>
          <rect
            className="selection-outside-shade"
            width={viewport.width}
            height={viewport.height}
            mask={`url(#${maskId})`}
          />
        </g>
      )}
      {outline.length > 0 && (
        <polygon
          className="area-outline"
          points={outline.map((p) => `${p.x},${p.y}`).join(' ')}
        />
      )}
      {shown && (
        <polygon
          className="area-border"
          role="button"
          tabIndex={0}
          aria-label="Move selected area"
          points={shown.points
            .map((p) => {
              const v = toView(viewport, p);
              return `${v.x},${v.y}`;
            })
            .join(' ')}
          onPointerDown={(event) => {
            if (
              disabled ||
              busy ||
              event.button !== 0 ||
              event.ctrlKey ||
              !actual
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            drag.current = {
              kind: 'move',
              area: actual,
              next: actual,
              start: point(event),
              id: event.pointerId,
            };
            stage.current?.setPointerCapture(event.pointerId);
          }}
          onKeyDown={(event) => {
            if (
              !actual ||
              disabled ||
              busy ||
              !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(
                event.key,
              )
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            const step = event.shiftKey ? 10 : 1;
            const [x, y] = viewport.convertToPdfPoint(
                event.key === 'ArrowLeft'
                  ? -step
                  : event.key === 'ArrowRight'
                    ? step
                    : 0,
                event.key === 'ArrowUp'
                  ? -step
                  : event.key === 'ArrowDown'
                    ? step
                    : 0,
              ),
              [a, b] = viewport.convertToPdfPoint(0, 0);
            commitMove(actual, moveArea(actual, x - a, y - b));
          }}
        />
      )}
      {shown?.image && committed.current && (
        <g
          className="image-controls"
          transform={`matrix(${viewport.transform.join(' ')}) translate(${shown.x} ${shown.y}) rotate(${shown.rotation})`}
        >
          {imageHandles.map(([handle, label, x, y]) => (
            <rect
              key={handle}
              className={`image-resize-handle resize-${handle}`}
              role="slider"
              tabIndex={disabled ? -1 : 0}
              aria-label={`Resize image ${label}`}
              aria-valuenow={Math.round(shown.width)}
              aria-valuemin={8}
              aria-valuetext={`${Math.round(shown.width)} by ${Math.round(shown.height)}`}
              width={handleSize}
              height={handleSize}
              x={shown.width * x - handleSize / 2}
              y={shown.height * y - handleSize / 2}
              onPointerDown={(event) =>
                startImageTransform(event, 'resize', handle)
              }
              onKeyDown={(event) => resizeByKeyboard(event, handle)}
            >
              <title>{`Resize ${label}; hold Ctrl to preserve aspect ratio. Arrow keys resize; Shift uses larger steps.`}</title>
            </rect>
          ))}
          <line
            className="image-rotation-stem"
            x1={shown.width / 2}
            y1={shown.height}
            x2={shown.width / 2}
            y2={shown.height + handleSize * 3}
          />
          <circle
            className="image-rotate-handle"
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label="Rotate image"
            aria-valuenow={Math.round(
              normaliseAngle(viewport.rotation - shown.rotation),
            )}
            aria-valuemin={0}
            aria-valuemax={359}
            cx={shown.width / 2}
            cy={shown.height + handleSize * 3}
            r={handleSize * 0.65}
            onPointerDown={(event) => startImageTransform(event, 'rotate')}
            onKeyDown={(event) => {
              if (
                !actual ||
                disabled ||
                busy ||
                ![
                  'ArrowLeft',
                  'ArrowRight',
                  'ArrowUp',
                  'ArrowDown',
                  'Home',
                ].includes(event.key)
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              const delta =
                (event.shiftKey ? 1 : 45) *
                (['ArrowLeft', 'ArrowUp'].includes(event.key) ? 1 : -1);
              commitMove(
                actual,
                orientArea(
                  actual,
                  event.key === 'Home'
                    ? viewport.rotation
                    : normaliseAngle(actual.rotation + delta),
                ),
              );
            }}
          >
            <title>
              Rotate image; snaps near 45 degrees. Arrow keys rotate; Shift uses
              one-degree steps.
            </title>
          </circle>
        </g>
      )}
    </svg>
  );
  const prompt = confirmRedact && (
    <dialog
      ref={redactPrompt}
      className="save-prompt-dialog"
      role="alertdialog"
      aria-labelledby="redact-title"
      aria-describedby="redact-description"
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setConfirmRedact(false);
      }}
    >
      <h3 id="redact-title">Redact this area?</h3>
      <p id="redact-description">
        {props.nativeImage
          ? 'This image will be rebuilt at its original resolution.'
          : 'This page will become an image at 150 DPI.'}{' '}
        Selected pixels will be replaced with the clear colour. Exports will
        contain only the rebuilt page, without its original text, links or
        vector content. The original file and Undo history remain in memory
        until cleared.
      </p>
      <div className="page-toolbar">
        <button
          type="button"
          className="danger"
          onClick={() => {
            void redact();
          }}
        >
          Redact area
        </button>
        <button
          ref={keepArea}
          type="button"
          onClick={() => setConfirmRedact(false)}
        >
          Cancel redaction
        </button>
      </div>
    </dialog>
  );
  return { tools, layer, prompt, busy, error, clearSelection, cancel };
}
