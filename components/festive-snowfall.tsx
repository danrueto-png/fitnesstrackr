"use client";

import { useEffect, useState } from "react";
import { APPEARANCE_EVENT, getStoredSnowEnabled, getStoredTheme, getStoredThemePreference, syncThemeChrome, type ThemeMode } from "../lib/appearance";

interface SnowParticle {
  x: number;
  y: number;
  r: number;
  speedY: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  alpha: number;
  tint: 0 | 1;
}

function readDomTheme(): ThemeMode {
  if (typeof document === "undefined") return "light";
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function createParticles(width: number, height: number): SnowParticle[] {
  const count = Math.min(54, Math.max(24, Math.round(width / 22)));
  const particles: SnowParticle[] = [];
  for (let i = 0; i < count; i++) {
    const depth = i % 3;
    const r =
      depth === 0
        ? 1.6 + Math.random() * 1.1
        : depth === 1
          ? 2.6 + Math.random() * 1.3
          : 3.7 + Math.random() * 1.5;
    const speedY =
      depth === 0
        ? 14 + Math.random() * 10
        : depth === 1
          ? 24 + Math.random() * 12
          : 34 + Math.random() * 14;
    const alpha =
      depth === 0
        ? 0.28 + Math.random() * 0.16
        : depth === 1
          ? 0.38 + Math.random() * 0.18
          : 0.44 + Math.random() * 0.2;
    particles.push({
      x: Math.random() * width,
      y: Math.random() * height,
      r,
      speedY,
      driftAmp: 6 + Math.random() * 10,
      driftFreq: 0.45 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      alpha,
      tint: i % 4 === 0 ? 1 : 0,
    });
  }
  return particles;
}

export function FestiveSnowfall() {
  const [mounted, setMounted] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [theme, setTheme] = useState<ThemeMode>("light");

  useEffect(() => {
    setMounted(true);
    const sync = () => {
      const resolved = getStoredTheme();
      syncThemeChrome(resolved, getStoredThemePreference());
      setEnabled(getStoredSnowEnabled());
      setTheme(resolved);
    };
    const syncDomOnly = () => {
      setEnabled(getStoredSnowEnabled());
      setTheme(readDomTheme());
    };
    sync();

    const observer = new MutationObserver(syncDomOnly);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const mql = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onVisibility = () => {
      if (document.visibilityState === "visible") sync();
    };

    window.addEventListener(APPEARANCE_EVENT, sync);
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", onVisibility);
    mql?.addEventListener("change", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener(APPEARANCE_EVENT, sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", onVisibility);
      mql?.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    if (!mounted || !enabled) return;

    const canvas = document.getElementById("ft-festive-snow") as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let particles = createParticles(width, height);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(nextW * dpr));
      canvas.height = Math.max(1, Math.floor(nextH * dpr));
      canvas.style.width = `${nextW}px`;
      canvas.style.height = `${nextH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (Math.abs(nextW - width) > 80 || Math.abs(nextH - height) > 80) {
        particles = createParticles(nextW, nextH);
      }
      width = nextW;
      height = nextH;
    };

    resize();
    window.addEventListener("resize", resize);

    const isDark = theme === "dark";
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    const drawParticle = (p: SnowParticle, xPos: number) => {
      if (isDark) {
        const a = Math.min(0.54, Math.max(0.18, p.alpha * 0.86));
        const rgb = p.tint === 1 ? "199, 210, 254" : "238, 244, 255";
        const grad = ctx.createRadialGradient(xPos, p.y, 0, xPos, p.y, p.r);
        grad.addColorStop(0, `rgba(${rgb}, ${a.toFixed(3)})`);
        grad.addColorStop(0.65, `rgba(${rgb}, ${(a * 0.6).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
      } else {
        const a = Math.min(0.38, Math.max(0.16, p.alpha * 0.62));
        const rgb = p.tint === 1 ? "138, 156, 212" : "116, 134, 196";
        const grad = ctx.createRadialGradient(xPos, p.y, 0, xPos, p.y, p.r);
        grad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.85, a + 0.35).toFixed(3)})`);
        grad.addColorStop(0.45, `rgba(${rgb}, ${a.toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
      }
      ctx.beginPath();
      ctx.arc(xPos, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawFrame = (elapsedSec: number) => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        const swayX = Math.sin(elapsedSec * p.driftFreq + p.phase) * p.driftAmp;
        drawParticle(p, p.x + swayX);
      }
    };

    if (reducedMotion) {
      drawFrame(0);
      return () => {
        window.removeEventListener("resize", resize);
      };
    }

    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    const tick = (now: number) => {
      if (document.hidden) {
        lastTs = now;
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      elapsed += dt;

      for (const p of particles) {
        p.y += p.speedY * dt;
        if (p.y - p.r > height) {
          p.y = -p.r - Math.random() * 14;
          p.x = Math.random() * width;
        }
      }

      drawFrame(elapsed);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [mounted, enabled, theme]);

  if (!mounted || !enabled) return null;

  return (
    <canvas
      id="ft-festive-snow"
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 40,
      }}
    />
  );
}
