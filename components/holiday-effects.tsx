"use client";

import { useEffect, useRef, useState } from "react";
import { holidaySchedule, shouldPlayNewYearFireworks } from "../lib/holiday-effects";

export { HeaderFireworks, NewYearSparkles } from "./header-fireworks";

export interface HolidayPreviewControls {
  enabled: boolean;
  onToggle: () => void;
  onPreview: () => void;
}

export const FIREWORKS_DURATION_MS = 4000;
const PREVIEW_SPARKLES_MS = 8000;

function readStorage(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function writeStorage(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* Storage may be unavailable. */ }
}

export function useHolidayEffects(userId: string, previewEnabled: boolean, timezone: string) {
  const preferenceKey = `fitnesstrackr:holiday-effects:${userId}`;
  const seenKey = `fitnesstrackr:new-year-2027:${userId}`;
  const [preference, setPreference] = useState<boolean | null>(null);
  const [hat, setHat] = useState(false);
  const [burst, setBurst] = useState(0);
  const [celebrating, setCelebrating] = useState(false);
  const [sparkles, setSparkles] = useState(false);
  const [previewSparkles, setPreviewSparkles] = useState(false);
  const openedAt = useRef<number | null>(null);
  const played = useRef(false);
  const lastBurst = useRef(0);
  const enabled = !previewEnabled || preference === true;

  useEffect(() => {
    if (!previewEnabled) return;
    function syncPreference() { setPreference(readStorage(preferenceKey) !== "off"); }
    syncPreference();
    window.addEventListener("storage", syncPreference);
    return () => window.removeEventListener("storage", syncPreference);
  }, [previewEnabled, preferenceKey]);

  function launch() {
    lastBurst.current += 1;
    setBurst(lastBurst.current);
    setCelebrating(true);
  }

  useEffect(() => {
    openedAt.current ??= Date.now();
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone;
    const { hatStarts, midnight, newYearEnd } = holidaySchedule(localTimezone);
    let timer: ReturnType<typeof setTimeout> | undefined;

    function update() {
      clearTimeout(timer);
      const now = Date.now();
      setHat(now >= hatStarts && now < midnight);
      const saved = readStorage(seenKey);
      const plays = saved === "seen" ? 1 : Math.max(0, Math.floor(Number(saved) || 0));
      if (!played.current && document.visibilityState !== "hidden" &&
        shouldPlayNewYearFireworks(now, openedAt.current ?? now, midnight, newYearEnd, plays)) {
        played.current = true;
        writeStorage(seenKey, String(plays + 1));
        launch();
      }
      setSparkles(now >= midnight && now < newYearEnd && (played.current || plays > 0));
      const boundary = [hatStarts, midnight, newYearEnd].find((time) => time > now);
      if (boundary !== undefined) {
        timer = setTimeout(update, Math.min(boundary - now, 12 * 60 * 60 * 1000));
      }
    }

    function syncSeen(event: StorageEvent) {
      if (event.key === seenKey) update();
    }
    update();
    window.addEventListener("storage", syncSeen);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", syncSeen);
      document.removeEventListener("visibilitychange", update);
    };
  }, [enabled, seenKey, timezone]);

  useEffect(() => {
    if (!celebrating) return;
    const timeout = setTimeout(() => setCelebrating(false), FIREWORKS_DURATION_MS);
    return () => clearTimeout(timeout);
  }, [burst, celebrating]);

  useEffect(() => {
    if (celebrating || !previewSparkles) return;
    const timeout = setTimeout(() => setPreviewSparkles(false), PREVIEW_SPARKLES_MS);
    return () => clearTimeout(timeout);
  }, [celebrating, previewSparkles]);

  const previewControls: HolidayPreviewControls | undefined = previewEnabled ? {
    enabled,
    onToggle: () => {
      writeStorage(preferenceKey, enabled ? "off" : "on");
      setPreference(!enabled);
      if (enabled) {
        setCelebrating(false);
        setPreviewSparkles(false);
      }
    },
    onPreview: () => {
      if (!enabled) return;
      setPreviewSparkles(true);
      launch();
    },
  } : undefined;

  return {
    hat: enabled && hat,
    fireworks: enabled && celebrating ? burst : null,
    sparkles: enabled && !celebrating && (sparkles || previewSparkles),
    previewControls,
  };
}

export function SantaHat() {
  return <span className="holiday-hat" aria-hidden="true"><i /><b /><em /></span>;
}
