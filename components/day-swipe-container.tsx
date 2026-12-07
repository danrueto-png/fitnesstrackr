"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ignoresHorizontalSwipe } from "./dashboard-navigation";
import { addDays } from "../lib/nutrition-model";

interface DaySwipeContainerProps {
  day: string;
  maxDay?: string;
  onChangeDay: (nextDay: string) => void;
  children: ReactNode;
  className?: string;
}

export function DaySwipeContainer({
  day,
  maxDay,
  onChangeDay,
  children,
  className,
}: DaySwipeContainerProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [dragX, setDragX] = useState(0);
  const [snapping, setSnapping] = useState(false);
  const suppressClickRef = useRef(false);
  const prevDayRef = useRef(day);
  const slideDirRef = useRef<"prev" | "next" | null>(null);

  if (prevDayRef.current !== day) {
    slideDirRef.current = day < prevDayRef.current ? "prev" : "next";
    prevDayRef.current = day;
  }

  const gestureRef = useRef<{
    active: boolean;
    source: "touch" | "mouse" | null;
    startX: number;
    startY: number;
    startTime: number;
    locked: "h" | "v" | null;
    dx: number;
  }>({ active: false, source: null, startX: 0, startY: 0, startTime: 0, locked: null, dx: 0 });

  const latestRef = useRef({ day, maxDay, onChangeDay });
  latestRef.current = { day, maxDay, onChangeDay };

  useEffect(() => {
    setDragX(0);
    setSnapping(false);
  }, [day]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const resetDragSmoothly = () => {
      setSnapping(true);
      setDragX(0);
      window.setTimeout(() => setSnapping(false), 230);
    };

    const clampDrag = (dx: number, canGoFuture: boolean) => {
      if (dx < 0 && !canGoFuture) return Math.max(-26, dx * 0.22);
      const abs = Math.abs(dx);
      const damped = abs <= 90 ? abs : 90 + (abs - 90) * 0.35;
      return dx < 0 ? -Math.min(130, damped) : Math.min(130, damped);
    };

    const finishGesture = () => {
      const g = gestureRef.current;
      if (!g.active) return;
      const { dx, locked, startTime } = g;
      g.active = false;
      g.locked = null;
      g.dx = 0;

      if (locked !== "h") return;

      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 90);

      const elapsed = Math.max(16, performance.now() - startTime);
      const velocity = Math.abs(dx) / elapsed;
      const shouldCommit = Math.abs(dx) >= 56 || (Math.abs(dx) >= 28 && velocity > 0.35);
      const { day: curDay, maxDay: curMax, onChangeDay: changeDayFn } = latestRef.current;
      const canGoFuture = !curMax || curDay < curMax;

      if (shouldCommit && dx > 0) {
        setSnapping(false);
        setDragX(0);
        changeDayFn(addDays(curDay, -1));
        return;
      }
      if (shouldCommit && dx < 0 && canGoFuture) {
        setSnapping(false);
        setDragX(0);
        changeDayFn(addDays(curDay, 1));
        return;
      }
      resetDragSmoothly();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        gestureRef.current.active = false;
        setDragX(0);
        return;
      }
      const target = e.target as Element | null;
      if (!target || ignoresHorizontalSwipe(target, stage)) return;
      const t = e.touches[0];
      gestureRef.current = {
        active: true,
        source: "touch",
        startX: t.clientX,
        startY: t.clientY,
        startTime: performance.now(),
        locked: null,
        dx: 0,
      };
      setSnapping(false);
    };

    const onTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (!g.active || g.source !== "touch" || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - g.startX;
      const dy = t.clientY - g.startY;
      if (g.locked === null) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          g.locked = "v";
          return;
        }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          g.locked = "h";
        } else {
          return;
        }
      }
      if (g.locked === "h") {
        if (e.cancelable) e.preventDefault();
        g.dx = dx;
        const { day: curDay, maxDay: curMax } = latestRef.current;
        setDragX(clampDrag(dx, !curMax || curDay < curMax));
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const target = e.target as Element | null;
      if (target?.closest("button, a, input, textarea, select, label, summary, [role='button'], [role='slider'], .recharts-wrapper")) return;
      if (!target || ignoresHorizontalSwipe(target, stage)) return;
      gestureRef.current = {
        active: true,
        source: "mouse",
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        locked: null,
        dx: 0,
      };
      setSnapping(false);
    };

    const onMouseMove = (e: MouseEvent) => {
      const g = gestureRef.current;
      if (!g.active || g.source !== "mouse") return;
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (g.locked === null) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          g.locked = "v";
          return;
        }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          g.locked = "h";
        } else {
          return;
        }
      }
      if (g.locked === "h") {
        g.dx = dx;
        const { day: curDay, maxDay: curMax } = latestRef.current;
        setDragX(clampDrag(dx, !curMax || curDay < curMax));
      }
    };

    stage.addEventListener("touchstart", onTouchStart, { passive: true });
    stage.addEventListener("touchmove", onTouchMove, { passive: false });
    stage.addEventListener("touchend", finishGesture, { passive: true });
    const cancelTouch = () => {
      gestureRef.current.active = false;
      resetDragSmoothly();
    };
    stage.addEventListener("touchcancel", cancelTouch, { passive: true });
    stage.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", finishGesture);

    return () => {
      stage.removeEventListener("touchstart", onTouchStart);
      stage.removeEventListener("touchmove", onTouchMove);
      stage.removeEventListener("touchend", finishGesture);
      stage.removeEventListener("touchcancel", cancelTouch);
      stage.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", finishGesture);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (document.querySelector("dialog[open], .silk-overlay")) return;
      const { day: curDay, maxDay: curMax, onChangeDay: changeDayFn } = latestRef.current;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        changeDayFn(addDays(curDay, -1));
      } else if (e.key === "ArrowRight" && (!curMax || curDay < curMax)) {
        e.preventDefault();
        changeDayFn(addDays(curDay, 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const trackAnimClass =
    dragX === 0 && !snapping && slideDirRef.current === "prev"
      ? "enter-from-left"
      : dragX === 0 && !snapping && slideDirRef.current === "next"
        ? "enter-from-right"
        : "";

  return (
    <div
      ref={stageRef}
      className={className ? `home-swipe-stage ${className}` : "home-swipe-stage"}
      aria-roledescription="Swipe horizontally to switch days"
      onClickCapture={(e) => {
        if (suppressClickRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div
        key={day}
        className={`home-swipe-track ${trackAnimClass}`}
        style={{
          transform: dragX !== 0 ? `translate3d(${dragX.toFixed(1)}px, 0, 0)` : undefined,
          opacity: dragX !== 0 ? Math.max(0.84, 1 - Math.abs(dragX) / 420) : undefined,
          transition: snapping
            ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease"
            : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}
