"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

export type SubpageNavigation = { back: () => void; root: () => void };
export const SubpageNavigationContext = createContext<RefObject<SubpageNavigation | null> | null>(null);

export function useSubpageNavigation(navigation: SubpageNavigation | null) {
  const active = useContext(SubpageNavigationContext);
  useLayoutEffect(() => {
    if (!active || !navigation) return;
    active.current = navigation;
    return () => {
      if (active.current === navigation) active.current = null;
    };
  }, [active, navigation]);
}

export function usePageStack<Page>(initial: Page) {
  const [page, setPage] = useState(initial);
  const stack = useRef<{ page: Page; scrollY: number }[]>([]);
  const pendingScroll = useRef<number | null>(null);

  useLayoutEffect(() => {
    const top = pendingScroll.current;
    if (top === null) return;
    window.scrollTo({ top, behavior: "instant" });
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top, behavior: "instant" });
      pendingScroll.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [page]);

  function push(next: Page) {
    stack.current.push({ page, scrollY: window.scrollY });
    pendingScroll.current = 0;
    setPage(next);
  }

  function back() {
    const previous = stack.current.pop();
    pendingScroll.current = previous?.scrollY ?? 0;
    setPage(previous ? previous.page : initial);
  }

  function root() {
    pendingScroll.current = stack.current[0]?.scrollY ?? 0;
    stack.current = [];
    setPage(initial);
  }

  return { page, push, back, root };
}

const gestureControls = "input, textarea, select, [contenteditable], [role='slider'], .recharts-wrapper, [data-swipe-ignore]";

export function ignoresHorizontalSwipe(target: Element, boundary: Element) {
  if (target.closest(gestureControls)) return true;
  for (let node: Element | null = target; node && node !== boundary; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 4 && /^(auto|scroll)$/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

export function useDashboardSwipeBack(resolve: (target: Element) => (() => void) | undefined) {
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;

  useEffect(() => {
    let gesture: { id: number; x: number; y: number; locked: boolean; target: Element } | null = null;
    let completed: { x: number; y: number; until: number } | null = null;

    function start(event: TouchEvent) {
      gesture = null;
      completed = null;
      if (event.touches.length !== 1 || !(event.target instanceof Element)) return;
      const target = event.target;
      const boundary = target.closest("[data-dashboard-back], .screen");
      if (!boundary || !resolveRef.current(target) || ignoresHorizontalSwipe(target, boundary)) return;
      if (window.getSelection()?.toString()) return;
      const touch = event.touches[0];
      gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, locked: false, target };
    }

    function move(event: TouchEvent) {
      if (!gesture) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || touch.identifier !== gesture.id) {
        gesture = null;
        return;
      }
      const left = gesture.x - touch.clientX;
      const vertical = Math.abs(gesture.y - touch.clientY);
      if (!gesture.locked) {
        if (left < -12 || (vertical > 12 && vertical >= left)) {
          gesture = null;
          return;
        }
        gesture.locked = left > 14 && left > vertical * 1.35;
      }
      if (gesture.locked && event.cancelable) event.preventDefault();
    }

    function end(event: TouchEvent) {
      const current = gesture;
      gesture = null;
      if (!current || !current.target.isConnected) return;
      const touch = Array.from(event.changedTouches).find(({ identifier }) => identifier === current.id);
      if (!touch) return;
      const left = current.x - touch.clientX;
      if (left < 58 || left <= Math.abs(current.y - touch.clientY) * 1.5) return;
      const back = resolveRef.current(current.target);
      if (!back) return;
      completed = { x: touch.clientX, y: touch.clientY, until: performance.now() + 100 };
      back();
    }

    function click(event: MouseEvent) {
      if (!completed || performance.now() > completed.until || event.detail === 0) return;
      if (Math.hypot(completed.x - event.clientX, completed.y - event.clientY) > 24) return;
      event.preventDefault();
      event.stopPropagation();
    }

    function cancel() { gesture = null; }

    document.addEventListener("touchstart", start, { passive: true, capture: true });
    document.addEventListener("touchmove", move, { passive: false, capture: true });
    document.addEventListener("touchend", end, { passive: true, capture: true });
    document.addEventListener("touchcancel", cancel, { passive: true, capture: true });
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("touchstart", start, true);
      document.removeEventListener("touchmove", move, true);
      document.removeEventListener("touchend", end, true);
      document.removeEventListener("touchcancel", cancel, true);
      document.removeEventListener("click", click, true);
    };
  }, []);
}
