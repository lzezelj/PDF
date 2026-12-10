import { Skeleton } from '../../shared/Skeleton';
import { RichTextInput } from './RichTextInput';
import type { TextRange } from './RichTextInput';
import {
  formatRange,
  formatBox,
  styleAt,
  layoutRichText,
} from '../../pdf/richText';
import type { TextStyle } from '../../pdf/pagePlan';
import { canvasFont } from '../../fonts/fontTypes';
import { useAreaSelection } from './useAreaSelection';
import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { AreaOverlay, TextOverlay } from '../../pdf/pagePlan';
import { textSupported } from '../../pdf/textOverlays';
import { wrapText } from '../../pdf/textLayout';
import { resizeTextBox } from '../../pdf/textBoxResize';
import type { ResizeHandle } from '../../pdf/textBoxResize';
import { ensureEditorFont } from '../../fonts/editorFont';
import { PageCanvas } from './PageCanvas';
import { ColourPicker } from './ColourPicker';
import { usePageZoom } from './usePageZoom';
import {
  normaliseAngle,
  rotateTextBox,
  snapTextAngle,
  textBoxCentre,
} from '../../pdf/textBoxRotation';
import { Icon, IconButton } from '../../shared/IconButton';

type Viewport = ReturnType<PDFPageProxy['getViewport']>;
type Point = { x: number; y: number };
type Gesture = {
  kind: 'create' | 'move' | 'resize' | 'rotate';
  start: Point;
  overlay?: TextOverlay;
  next?: TextOverlay;
  origin?: DOMRect;
  handle?: ResizeHandle;
};
type Props = {
  nativeImage?: boolean;
  document: PDFDocumentProxy;
  index: number;
  rotation: number;
  texts: TextOverlay[];
  areas: AreaOverlay[];
  redaction?: AreaOverlay;
  onRedact: (base: AreaOverlay) => void;
  onProcessingChange: (busy: boolean) => void;
  onAreasChange: (areas: AreaOverlay[]) => void;
  disabled: boolean;
  onChange: (texts: TextOverlay[]) => void;
};
const ascent = 0.95;

export function TextBoxEditor({
  nativeImage = false,
  document,
  index,
  rotation,
  texts,
  areas,
  redaction,
  onRedact,
  onProcessingChange,
  onAreasChange,
  disabled,
  onChange,
}: Props) {
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [available, setAvailable] = useState({ width: 0, height: 0 });
  const [mode, setMode] = useState(false);
  const [range, setRange] = useState<(TextRange & { id: string }) | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(24);
  const [sizeError, setSizeError] = useState('');
  const [inputError, setInputError] = useState('');
  const [angleError, setAngleError] = useState('');
  const [sizeInput, setSizeInput] = useState('24');
  const [angleInput, setAngleInput] = useState('0');
  const [formatting, setFormatting] = useState({
    bold: false,
    italic: false,
    underline: false,
  });
  const [color, setColor] = useState('#000000');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<TextOverlay | null>(null);
  const [rectangle, setRectangle] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const focusNew = useRef<string | null>(null);
  const areaSelection = useAreaSelection({
    nativeImage,
    document,
    index,
    rotation,
    viewport,
    stage,
    viewer,
    texts,
    areas,
    redaction,
    onRedact,
    onBusyChange: onProcessingChange,
    canSelectImage: !mode,
    disabled,
    onChange: onAreasChange,
    onActivate: () => {
      setMode(false);
      setSelected(null);
    },
  });
  const { zoom, changeZoom } = usePageZoom(viewer, stage, () => {
    cancel();
    areaSelection.cancel();
  });
  const fitScale =
    viewport && available.width && available.height
      ? Math.min(
          available.width / viewport.width,
          available.height / viewport.height,
        )
      : 1;
  const scale = fitScale * zoom;

  useEffect(() => {
    let active = true;
    void ensureEditorFont()
      .then(() => {
        if (active) setReady(true);
      })
      .catch(() => {
        if (active)
          setError(
            'Could not load the local font. Reopen this editor to try again.',
          );
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const element = viewer.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setAvailable({
        width: Math.floor(entry.contentRect.width),
        height: Math.floor(entry.contentRect.height),
      }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (zoom === 1 && viewer.current) {
      viewer.current.scrollTop = 0;
      viewer.current.scrollLeft = 0;
    }
  }, [zoom, available.width, available.height]);
  const active = texts.find((text) => text.id === selected);
  useEffect(() => {
    setSizeError('');
    setAngleError('');
    setInputError('');
  }, [selected]);
  const selectedRange =
    active && range?.id === active.id && range.end > range.start ? range : null;
  const currentStyle = active
    ? styleAt(active, selectedRange?.start ?? 0)
    : null;
  const pressed = (style: 'bold' | 'italic' | 'underline') =>
    active
      ? selectedRange
        ? Array.from(
            { length: selectedRange.end - selectedRange.start },
            (_, i) => styleAt(active, selectedRange.start + i)[style],
          ).every(Boolean)
        : Array.from(
            { length: Math.max(1, active.text.length) },
            (_, i) => styleAt(active, i)[style],
          ).every(Boolean)
      : formatting[style];
  const angleOf = (text: TextOverlay) =>
    normaliseAngle((viewport?.rotation ?? 0) - (text.rotation ?? 0));
  const selectedPreview = preview?.id === selected ? preview : active;
  useEffect(
    () =>
      setAngleInput(
        String(
          selectedPreview ? Math.round(angleOf(selectedPreview) * 10) / 10 : 0,
        ),
      ),
    [selected, selectedPreview?.rotation, viewport?.rotation],
  );
  function changeAngle(angle: number) {
    if (!active || !viewport || !Number.isFinite(angle)) return;
    onChange(
      texts.map((text) =>
        text.id === active.id
          ? rotateTextBox(text, viewport.rotation - angle)
          : text,
      ),
    );
  }

  useEffect(
    () => setSizeInput(String(currentStyle?.size ?? fontSize)),
    [selected, currentStyle?.size, fontSize],
  );
  function layout(overlay: TextOverlay): TextOverlay {
    const canvas = globalThis.document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    context.font = canvasFont(overlay);
    const width = Math.max(
      24,
      overlay.width ??
        Math.max(120, context.measureText(overlay.text).width + 4),
    );
    const lines = wrapText(
      overlay.text,
      Math.max(1, width - 2 * (overlay.padding ?? 0)),
      (text) => context.measureText(text).width,
    );
    return {
      ...overlay,
      width,
      lines,
      height: Math.max(
        overlay.height ?? 0,
        overlay.spans?.length
          ? layoutRichText({ ...overlay, width }, (value, style) => {
              context.font = canvasFont(style);
              return context.measureText(value).width;
            }).height
          : lines.length * overlay.size * 1.2 + 2 * (overlay.padding ?? 0),
      ),
    };
  }
  function point(
    event: { clientX: number; clientY: number },
    clamp = true,
  ): Point {
    const rect = stage.current!.getBoundingClientRect();
    const x = (event.clientX - rect.left) / scale,
      y = (event.clientY - rect.top) / scale;
    return clamp
      ? {
          x: Math.max(0, Math.min(viewport!.width, x)),
          y: Math.max(0, Math.min(viewport!.height, y)),
        }
      : { x, y };
  }
  function createBox(x: number, y: number, width: number, height: number) {
    if (!viewport) return;
    x = Math.max(0, Math.min(x, viewport.width - 24));
    y = Math.max(0, Math.min(y, viewport.height - fontSize * 1.4));
    width = Math.min(width, viewport.width - x);
    const [px, py] = viewport.convertToPdfPoint(
      x + 4,
      y + 4 + fontSize * ascent,
    );
    const overlay = layout({
      id: crypto.randomUUID(),
      text: '',
      x: px,
      y: py,
      size: fontSize,
      ...formatting,
      color,
      width: Math.max(24, width),
      height,
      rotation: viewport.rotation,
      padding: 4,
    });
    focusNew.current = overlay.id;
    setSelected(overlay.id);
    setMode(false);
    onChange([...texts, overlay]);
  }
  function changeStyle(patch: Partial<TextStyle>) {
    if (active)
      onChange(
        texts.map((text) =>
          text.id === active.id
            ? layout(
                selectedRange
                  ? formatRange(
                      text,
                      selectedRange.start,
                      selectedRange.end,
                      patch,
                    )
                  : formatBox(text, patch),
              )
            : text,
        ),
      );
  }
  function startHandle(
    event: React.PointerEvent<HTMLElement>,
    overlay: TextOverlay,
    kind: 'move' | 'resize' | 'rotate',
    handle?: ResizeHandle,
  ) {
    if (disabled || !viewport || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(overlay.id);
    setRange(null);
    if (kind === 'move')
      (event.currentTarget.closest('.text-box') as HTMLElement).focus();
    else event.currentTarget.focus();
    gesture.current = {
      kind,
      handle,
      start: point(event, kind !== 'rotate'),
      overlay,
      origin: event.currentTarget.closest('.text-box')!.getBoundingClientRect(),
    };
  }
  function move(event: React.PointerEvent<HTMLElement>) {
    const current = gesture.current;
    if (!current || !viewport) return;
    const nextPoint = point(event, current.kind !== 'rotate');
    if (current.kind === 'create') {
      setRectangle({
        x: Math.min(current.start.x, nextPoint.x),
        y: Math.min(current.start.y, nextPoint.y),
        width: Math.abs(nextPoint.x - current.start.x),
        height: Math.abs(nextPoint.y - current.start.y),
      });
      return;
    }
    const overlay = current.overlay!;
    if (current.kind === 'rotate') {
      const centre = textBoxCentre(overlay),
        [cx, cy] = viewport.convertToViewportPoint(centre.x, centre.y);
      const delta =
        Math.atan2(nextPoint.y - cy, nextPoint.x - cx) -
        Math.atan2(current.start.y - cy, current.start.x - cx);
      current.next = rotateTextBox(
        overlay,
        snapTextAngle((overlay.rotation ?? 0) - (delta * 180) / Math.PI),
      );
      setPreview(current.next);
      return;
    }

    const dx = nextPoint.x - current.start.x,
      dy = nextPoint.y - current.start.y;
    const [vx, vy] = viewport.convertToViewportPoint(overlay.x, overlay.y);
    const [px, py] = viewport.convertToPdfPoint(vx + dx, vy + dy);
    if (current.kind === 'move') {
      const bounds = stage.current!.getBoundingClientRect(),
        box = current.origin!;
      const mx = Math.max(
        (bounds.left - box.left) / scale,
        Math.min(dx, (bounds.right - box.right) / scale),
      );
      const my = Math.max(
        (bounds.top - box.top) / scale,
        Math.min(dy, (bounds.bottom - box.bottom) / scale),
      );
      const [x, y] = viewport.convertToPdfPoint(vx + mx, vy + my);
      current.next = { ...overlay, x, y };
    } else {
      const angle = ((overlay.rotation ?? 0) * Math.PI) / 180;
      const lx =
        Math.cos(angle) * (px - overlay.x) + Math.sin(angle) * (py - overlay.y);
      const ly =
        Math.sin(angle) * (px - overlay.x) - Math.cos(angle) * (py - overlay.y);
      current.next = resizeTextBox(
        overlay,
        lx,
        ly,
        current.handle ?? 'se',
        layout,
      );
    }
    setPreview(current.next);
  }
  function finish(event: React.PointerEvent<HTMLElement>) {
    const current = gesture.current;
    if (!current) return;
    if (current.kind === 'create') {
      const end = point(event),
        width = Math.abs(end.x - current.start.x),
        height = Math.abs(end.y - current.start.y);
      createBox(
        Math.min(end.x, current.start.x),
        Math.min(end.y, current.start.y),
        width < 8 ? Math.min(180, viewport!.width - current.start.x) : width,
        Math.max(height, fontSize * 1.4),
      );
    } else if (current.next)
      onChange(
        texts.map((text) =>
          text.id === current.overlay!.id ? current.next! : text,
        ),
      );
    gesture.current = null;
    setPreview(null);
    setRectangle(null);
  }
  function cancel() {
    gesture.current = null;
    setPreview(null);
    setRectangle(null);
  }
  function keyboardMove(
    event: React.KeyboardEvent,
    overlay: TextOverlay,
    handle?: ResizeHandle,
  ) {
    if (!viewport || disabled) return;
    const step = event.shiftKey ? 10 : 1;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      onChange(texts.filter((text) => text.id !== overlay.id));
      return;
    }
    if (!delta[event.key]) return;
    event.preventDefault();
    const [dx, dy] = delta[event.key];
    const [vx, vy] = viewport.convertToViewportPoint(overlay.x, overlay.y);
    const [x, y] = viewport.convertToPdfPoint(
      Math.max(0, Math.min(viewport.width, vx + dx)),
      Math.max(0, Math.min(viewport.height, vy + dy)),
    );
    const angle = ((overlay.rotation ?? 0) * Math.PI) / 180;
    const lx =
      Math.cos(angle) * (x - overlay.x) + Math.sin(angle) * (y - overlay.y);
    const ly =
      Math.sin(angle) * (x - overlay.x) - Math.cos(angle) * (y - overlay.y);
    onChange(
      texts.map((text) =>
        text.id !== overlay.id
          ? text
          : handle
            ? resizeTextBox(text, lx, ly, handle, layout)
            : { ...text, x, y },
      ),
    );
  }
  function removeSelected(event: React.KeyboardEvent) {
    if (
      disabled ||
      !selected ||
      (event.key !== 'Delete' && event.key !== 'Backspace')
    )
      return;
    const target = event.target as HTMLElement;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target.isContentEditable
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    onChange(texts.filter((text) => text.id !== selected));
    setSelected(null);
    stage.current?.focus();
  }

  return (
    <div className="editor-workspace" onKeyDown={removeSelected}>
      {areaSelection.prompt}
      <div className="editor-control-groups">
        {areaSelection.tools}
        <fieldset className="editor-control-group">
          <legend>Text</legend>
          <div
            className="editor-group-content text-box-toolbar"
            role="group"
            aria-label="Text tools"
          >
            <IconButton
              label="Text"
              icon="text"
              aria-pressed={mode}
              disabled={disabled || !ready || !viewport}
              onClick={() => {
                areaSelection.clearSelection();
                setMode(!mode);
                setSelected(null);
              }}
            />
            {(['bold', 'italic', 'underline'] as const).map((style) => (
              <IconButton
                key={style}
                label={style[0].toUpperCase() + style.slice(1)}
                icon={style}
                aria-pressed={pressed(style)}
                onMouseDown={(event) => event.preventDefault()}
                disabled={disabled || !ready}
                onClick={() => {
                  const value = !pressed(style);
                  setFormatting((previous) => ({
                    ...previous,
                    [style]: value,
                  }));
                  changeStyle({ [style]: value });
                }}
              />
            ))}
            <label>
              Size{' '}
              <input
                aria-label="Font size"
                type="number"
                min="8"
                max="144"
                value={sizeInput}
                aria-invalid={Boolean(sizeError)}
                aria-describedby={sizeError ? 'text-size-error' : undefined}
                disabled={disabled || !ready}
                onBlur={() => {
                  if (!sizeError)
                    setSizeInput(String(currentStyle?.size ?? fontSize));
                }}
                onChange={(event) => {
                  setSizeInput(event.target.value);
                  const size = Number(event.target.value);
                  if (
                    event.target.value.trim() &&
                    Number.isFinite(size) &&
                    size >= 8 &&
                    size <= 144
                  ) {
                    setSizeError('');
                    setFontSize(size);
                    changeStyle({ size });
                  } else
                    setSizeError(
                      'Font size must be between 8 and 144. The previous size is kept until you enter a valid value.',
                    );
                }}
              />
            </label>
            <label className="compact-angle-field">
              Angle{' '}
              <input
                aria-label="Text rotation"
                title="Text rotation in degrees"
                type="number"
                step="45"
                value={angleInput}
                aria-invalid={Boolean(angleError)}
                aria-describedby={angleError ? 'text-angle-error' : undefined}
                disabled={disabled || !active}
                onChange={(event) => {
                  setAngleInput(event.target.value);
                  if (
                    event.target.value.trim() &&
                    Number.isFinite(Number(event.target.value))
                  ) {
                    setAngleError('');
                    changeAngle(Number(event.target.value));
                  } else
                    setAngleError(
                      'Enter a valid text rotation angle. The previous angle is kept.',
                    );
                }}
                onBlur={() => {
                  if (!angleError)
                    setAngleInput(
                      String(
                        active ? Math.round(angleOf(active) * 10) / 10 : 0,
                      ),
                    );
                }}
              />
            </label>
            <ColourPicker
              value={currentStyle?.color ?? color}
              disabled={disabled || !ready}
              onChange={(value) => {
                setColor(value);
                changeStyle({ color: value });
              }}
            />
          </div>
        </fieldset>
        <fieldset className="editor-control-group">
          <legend>Zoom</legend>
          <div
            className="editor-group-content"
            role="group"
            aria-label="Page zoom"
          >
            <IconButton
              label="Zoom out"
              icon="zoomOut"
              disabled={zoom <= 1}
              onClick={() => changeZoom(zoom - 0.25)}
            />
            <output className="sr-only" aria-label="Zoom level">
              {`${Math.round(zoom * 100)}%`}
            </output>
            <IconButton
              label="Zoom in"
              icon="zoomIn"
              disabled={zoom >= 4}
              onClick={() => changeZoom(zoom + 0.25)}
            />
            <IconButton
              label="Fit page"
              icon="fit"
              onClick={() => changeZoom(1)}
            />
          </div>
        </fieldset>
      </div>
      {!ready && !error && <Skeleton label="Loading local font" count={1} />}
      {error && <p role="alert">{error}</p>}
      {sizeError && (
        <p id="text-size-error" role="alert">
          {sizeError}
        </p>
      )}
      {angleError && (
        <p id="text-angle-error" role="alert">
          {angleError}
        </p>
      )}
      {inputError && <p role="alert">{inputError}</p>}
      {areaSelection.busy && (
        <Skeleton label="Processing selection or image" count={1} />
      )}
      {areaSelection.error && <p role="alert">{areaSelection.error}</p>}
      {texts.some((text) => !textSupported(text.text)) && (
        <p role="alert">
          Liberation Sans does not contain one or more characters. Replace them
          before saving.
        </p>
      )}
      <div
        ref={viewer}
        className={`editor-canvas ${zoom === 1 ? 'fit-page' : 'zoomed-page'}`}
      >
        <div
          className="editor-page-space"
          style={{
            width: viewport
              ? Math.max(available.width, viewport.width * scale)
              : '100%',
            height: viewport
              ? Math.max(available.height, viewport.height * scale)
              : '100%',
          }}
        >
          <div
            ref={stage}
            className={`text-stage ${mode ? 'creating' : ''}`}
            style={{
              width: viewport ? viewport.width * scale : '100%',
              height: viewport ? viewport.height * scale : undefined,
            }}
            role="group"
            aria-label="Page text boxes"
            tabIndex={0}
            onPointerDown={(event) => {
              if (disabled || !ready || !viewport || event.button !== 0) return;
              setSelected(null);
              if (!mode) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              gesture.current = { kind: 'create', start: point(event) };
            }}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={cancel}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && gesture.current) {
                event.preventDefault();
                event.stopPropagation();
                cancel();
              } else if (
                mode &&
                event.target === event.currentTarget &&
                event.key === 'Enter'
              ) {
                event.preventDefault();
                createBox(
                  viewport!.width * 0.2,
                  Math.max(0, (viewport!.height - fontSize * 2) / 2),
                  viewport!.width * 0.6,
                  fontSize * 2,
                );
              }
            }}
          >
            <PageCanvas
              document={document}
              index={index}
              rotation={rotation}
              maxDimension={
                viewport
                  ? Math.min(
                      4096,
                      Math.max(
                        800,
                        Math.ceil(
                          Math.max(viewport.width, viewport.height) *
                            scale *
                            window.devicePixelRatio,
                        ),
                      ),
                    )
                  : 1600
              }
              redaction={redaction}
              onViewport={setViewport}
            />
            {ready &&
              viewport &&
              texts.map((original, position) => {
                const overlay =
                  preview?.id === original.id ? preview : original;
                const angle = ((overlay.rotation ?? 0) * Math.PI) / 180,
                  cos = Math.cos(angle),
                  sin = Math.sin(angle),
                  t = viewport.transform;
                const [left, top] = viewport.convertToViewportPoint(
                  overlay.x -
                    cos * (overlay.padding ?? 0) -
                    sin * (overlay.size * ascent + (overlay.padding ?? 0)),
                  overlay.y -
                    sin * (overlay.padding ?? 0) +
                    cos * (overlay.size * ascent + (overlay.padding ?? 0)),
                );
                const a = (t[0] * cos + t[2] * sin) * scale,
                  b = (t[1] * cos + t[3] * sin) * scale,
                  c = (t[0] * sin - t[2] * cos) * scale,
                  d = (t[1] * sin - t[3] * cos) * scale;
                return (
                  <div
                    key={overlay.id}
                    className={`text-box ${selected === overlay.id ? 'active' : ''}`}
                    style={{
                      left: left * scale,
                      top: top * scale,
                      width: overlay.width ?? 180,
                      height: overlay.height ?? overlay.size * 1.2,
                      transform: `matrix(${a},${b},${c},${d},0,0)`,
                    }}
                    role="group"
                    aria-label={`Text box ${position + 1} controls`}
                    tabIndex={0}
                    onFocus={(event) => {
                      if (event.target === event.currentTarget) {
                        setRange(null);
                        setSelected(overlay.id);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.target === event.currentTarget)
                        keyboardMove(event, original);
                    }}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      if (event.target === event.currentTarget)
                        startHandle(event, original, 'move');
                    }}
                    onPointerMove={move}
                    onPointerUp={finish}
                    onPointerCancel={cancel}
                  >
                    {(['top', 'right', 'bottom', 'left'] as const).map(
                      (edge) => (
                        <span
                          key={edge}
                          className={`text-box-border border-${edge}`}
                          aria-hidden="true"
                          style={
                            { '--hit': `${8 / scale}px` } as React.CSSProperties
                          }
                          onPointerDown={(event) =>
                            startHandle(event, original, 'move')
                          }
                        />
                      ),
                    )}
                    <span
                      className="text-box-rotate"
                      role="slider"
                      tabIndex={disabled ? -1 : 0}
                      aria-label={`Rotate text box ${position + 1}`}
                      aria-valuenow={Math.round(angleOf(overlay) * 10) / 10}
                      aria-valuemin={0}
                      aria-valuemax={360}
                      aria-valuetext={`${Math.round(angleOf(overlay) * 10) / 10} degrees`}
                      title="Rotate text box; snaps every 45 degrees"
                      style={{
                        width: 24 / scale,
                        height: 24 / scale,
                        left: '50%',
                        top: -30 / scale,
                        marginLeft: -12 / scale,
                        fontSize: 14 / scale,
                      }}
                      onFocus={() => setSelected(overlay.id)}
                      onPointerDown={(event) =>
                        startHandle(event, original, 'rotate')
                      }
                      onKeyDown={(event) => {
                        if (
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
                        const step = event.shiftKey ? 1 : 45;
                        const angle =
                          event.key === 'Home'
                            ? 0
                            : angleOf(original) +
                              (['ArrowRight', 'ArrowDown'].includes(event.key)
                                ? step
                                : -step);
                        onChange(
                          texts.map((text) =>
                            text.id === original.id
                              ? rotateTextBox(
                                  text,
                                  (viewport?.rotation ?? 0) - angle,
                                )
                              : text,
                          ),
                        );
                      }}
                    >
                      <Icon name="rotate" />
                    </span>
                    <RichTextInput
                      overlay={overlay}
                      onError={setInputError}
                      label={`Text box ${position + 1}`}
                      disabled={disabled}
                      focus={focusNew.current === overlay.id}
                      onFocus={() => setSelected(overlay.id)}
                      onRange={(value) =>
                        setRange((previous) =>
                          previous?.id === overlay.id &&
                          previous.start === value.start &&
                          previous.end === value.end
                            ? previous
                            : { ...value, id: overlay.id },
                        )
                      }
                      onChange={(value) =>
                        onChange(
                          texts.map((text) =>
                            text.id === overlay.id ? layout(value) : text,
                          ),
                        )
                      }
                    />
                    {(
                      [
                        ['nw', 'top left'],
                        ['n', 'top'],
                        ['ne', 'top right'],
                        ['e', 'right'],
                        ['se', 'bottom right'],
                        ['s', 'bottom'],
                        ['sw', 'bottom left'],
                        ['w', 'left'],
                      ] as const
                    ).map(([handle, label]) => (
                      <span
                        key={handle}
                        className={`text-box-handle handle-${handle}`}
                        role="slider"
                        tabIndex={disabled ? -1 : 0}
                        aria-label={`Resize text box ${position + 1} ${label}`}
                        aria-valuenow={Math.round(overlay.width ?? 120)}
                        aria-valuemin={24}
                        aria-valuetext={`${Math.round(overlay.width ?? 120)} by ${Math.round(overlay.height ?? overlay.size * 1.2)}`}
                        title={`Resize ${label}`}
                        style={
                          {
                            '--handle': `${12 / scale}px`,
                            '--hit': `${22 / scale}px`,
                          } as React.CSSProperties
                        }
                        onFocus={() => setSelected(overlay.id)}
                        onPointerDown={(event) =>
                          startHandle(event, original, 'resize', handle)
                        }
                        onKeyDown={(event) =>
                          keyboardMove(event, original, handle)
                        }
                      />
                    ))}
                  </div>
                );
              })}
            {areaSelection.layer}
            {rectangle && (
              <div
                className="text-box-outline"
                style={{
                  left: rectangle.x * scale,
                  top: rectangle.y * scale,
                  width: rectangle.width * scale,
                  height: rectangle.height * scale,
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
