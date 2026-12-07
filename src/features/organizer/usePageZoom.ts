import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

type Point = { clientX: number; clientY: number };
type Anchor = { u: number; v: number; clientX: number; clientY: number };
export function usePageZoom(
  viewer: RefObject<HTMLDivElement | null>,
  stage: RefObject<HTMLDivElement | null>,
  onPinch: () => void,
) {
  const [zoom, setZoom] = useState(1);
  const value = useRef(1),
    anchor = useRef<Anchor | null>(null),
    cancel = useRef(onPinch);
  cancel.current = onPinch;
  const touches = useRef<{
    distance: number;
    zoom: number;
    anchor: Anchor;
  } | null>(null);
  function changeZoom(next: number, point?: Point, fixed?: Anchor) {
    const rect = stage.current?.getBoundingClientRect(),
      container = viewer.current?.getBoundingClientRect();
    next = Math.max(1, Math.min(4, next));
    if (rect && container) {
      const target = point ?? {
        clientX: container.left + container.width / 2,
        clientY: container.top + container.height / 2,
      };
      anchor.current = fixed
        ? { ...fixed, clientX: target.clientX, clientY: target.clientY }
        : {
            clientX: target.clientX,
            clientY: target.clientY,
            u: (target.clientX - rect.left) / rect.width,
            v: (target.clientY - rect.top) / rect.height,
          };
    }
    value.current = next;
    setZoom(next);
  }
  useLayoutEffect(() => {
    const pending = anchor.current,
      container = viewer.current,
      rect = stage.current?.getBoundingClientRect();
    if (!pending || !container || !rect) return;
    anchor.current = null;
    container.scrollLeft +=
      rect.left + pending.u * rect.width - pending.clientX;
    container.scrollTop += rect.top + pending.v * rect.height - pending.clientY;
  }, [zoom, viewer, stage]);
  useEffect(() => {
    const element = viewer.current;
    if (!element) return;
    let pan: {
      id: number;
      x: number;
      y: number;
      left: number;
      top: number;
    } | null = null;
    let suppressClick = false;
    const panStart = (event: PointerEvent) => {
      if (
        event.pointerType !== 'mouse' ||
        event.button !== 0 ||
        !event.ctrlKey ||
        value.current <= 1 ||
        (event.target as Element).closest(
          '.image-resize-handle, .image-rotate-handle',
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      cancel.current();
      pan = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: element.scrollLeft,
        top: element.scrollTop,
      };
      suppressClick = true;
      element.setPointerCapture(event.pointerId);
      element.classList.add('panning-page');
    };
    const panMove = (event: PointerEvent) => {
      if (!pan || event.pointerId !== pan.id) return;
      event.preventDefault();
      event.stopPropagation();
      element.scrollLeft = pan.left - (event.clientX - pan.x);
      element.scrollTop = pan.top - (event.clientY - pan.y);
    };
    const panEnd = (event: PointerEvent) => {
      if (!pan || event.pointerId !== pan.id) return;
      event.stopPropagation();
      pan = null;
      element.classList.remove('panning-page');
      if (element.hasPointerCapture(event.pointerId))
        element.releasePointerCapture(event.pointerId);
    };
    const click = (event: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    };
    element.addEventListener('pointerdown', panStart, true);
    element.addEventListener('pointermove', panMove, true);
    element.addEventListener('pointerup', panEnd, true);
    element.addEventListener('pointercancel', panEnd, true);
    element.addEventListener('lostpointercapture', panEnd, true);
    element.addEventListener('click', click, true);
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const pixels =
        event.deltaY *
        (event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? element.clientHeight
            : 1);
      changeZoom(value.current * Math.exp(-pixels * 0.002), event);
    };
    const pair = (event: TouchEvent) => {
      const [a, b] = Array.from(event.touches);
      return {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        clientX: (a.clientX + b.clientX) / 2,
        clientY: (a.clientY + b.clientY) / 2,
      };
    };
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      cancel.current();
      const p = pair(event),
        r = stage.current!.getBoundingClientRect();
      touches.current = {
        distance: p.distance,
        zoom: value.current,
        anchor: {
          ...p,
          u: (p.clientX - r.left) / r.width,
          v: (p.clientY - r.top) / r.height,
        },
      };
    };
    const move = (event: TouchEvent) => {
      if (!touches.current || event.touches.length !== 2) return;
      event.preventDefault();
      const p = pair(event);
      changeZoom(
        (touches.current.zoom * p.distance) /
          Math.max(1, touches.current.distance),
        p,
        touches.current.anchor,
      );
    };
    const end = () => {
      touches.current = null;
    };
    element.addEventListener('wheel', wheel, { passive: false });
    element.addEventListener('touchstart', start, { passive: false });
    element.addEventListener('touchmove', move, { passive: false });
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    return () => {
      element.removeEventListener('pointerdown', panStart, true);
      element.removeEventListener('pointermove', panMove, true);
      element.removeEventListener('pointerup', panEnd, true);
      element.removeEventListener('pointercancel', panEnd, true);
      element.removeEventListener('lostpointercapture', panEnd, true);
      element.removeEventListener('click', click, true);
      element.classList.remove('panning-page');
      element.removeEventListener('wheel', wheel);
      element.removeEventListener('touchstart', start);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
    };
  }, [viewer, stage]);
  useEffect(() => {
    const dialog = viewer.current?.closest('dialog');
    if (!dialog) return;
    dialog.addEventListener('keydown', keyboardZoom);
    return () => dialog.removeEventListener('keydown', keyboardZoom);
  }, [viewer]);
  function keyboardZoom(event: KeyboardEvent) {
    if (
      Array.from(document.querySelectorAll('dialog[open]')).at(-1) !==
      viewer.current?.closest('dialog')
    )
      return;
    const element = event.target as HTMLElement;
    if (
      !event.ctrlKey &&
      !event.metaKey &&
      (element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement ||
        element.isContentEditable)
    )
      return;
    if (!['+', '=', '-', '0'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    changeZoom(
      event.key === '0'
        ? 1
        : value.current + (event.key === '-' ? -0.25 : 0.25),
    );
  }
  return { zoom, changeZoom };
}
