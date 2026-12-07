"use client";

import { useEffect, useRef } from "react";

const bursts = [
  { start: .05, rise: .65, from: .40, x: .24, y: .43, colors: ["#ffb32e", "#ffdb72", "#fff0a7"], rings: [55, 19] },
  { start: .58, rise: .72, from: .61, x: .74, y: .39, colors: ["#55c5ff", "#b6a3ff", "#e8baff"], rings: [59, 24] },
  { start: 1.27, rise: .67, from: .47, x: .51, y: .30, colors: ["#ff5a9a", "#ff7968", "#ffd67b"], rings: [63, 26] },
];

const fireworks = bursts.map((burst, burstIndex) => ({
  ...burst,
  sparks: burst.rings.flatMap((count, ring) => Array.from({ length: count }, (_, index) => {
    const variation = Math.sin((index + 1) * 45.81 + burstIndex * 3.2);
    const angle = index / count * Math.PI * 2 + ring * .27 + variation * .065;
    const speed = (ring === 0 ? 226 : 123) + variation * 29;
    return {
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      trail: ring === 0 ? .13 : .09,
      life: 1.52 + variation * .23,
      color: burst.colors[index % burst.colors.length],
    };
  })),
}));

const sparkles = [
  [9, 24, 0], [18, 64, 1.4], [27, 37, 3.3], [38, 75, .5],
  [46, 17, 2.2], [58, 48, 4.2], [66, 33, 1], [76, 69, 3.9],
  [84, 21, 2.8], [92, 54, .8],
];

export function NewYearSparkles() {
  return (
    <div className="new-year-sparkles" aria-hidden="true">
      {sparkles.map(([x, y, delay]) => (
        <i key={x} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `-${delay}s` }} />
      ))}
    </div>
  );
}

export function HeaderFireworks({ durationMs }: { durationMs: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;

    const frameCanvas = element;
    const ctx = context;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let width = 0;
    let height = 0;
    let scale = 1;
    const start = performance.now();

    function line(x1: number, y1: number, x2: number, y2: number, width: number, color: string, alpha: number) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    function draw(elapsed: number) {
      ctx.clearRect(0, 0, width, height);
      for (const burst of fireworks) {
        const age = motion.matches ? burst.rise + .53 : elapsed - burst.start;
        if (age < 0) continue;

        const x = burst.x * width;
        const y = burst.y * height;
        if (age < burst.rise) {
          const progress = age / burst.rise;
          const progressBehind = Math.max(0, progress - .20);
          const originX = burst.from * width;
          const launchDepth = height * .91 - y;
          const travel = (p: number) => 1 - (1 - p) ** 1.55;
          const headX = originX + (x - originX) * progress * progress;
          const headY = y + launchDepth * (1 - travel(progress));
          const tailX = originX + (x - originX) * progressBehind * progressBehind;
          const tailY = y + launchDepth * (1 - travel(progressBehind));
          line(tailX, tailY, headX, headY, 4.1 * scale, burst.colors[0], .25);
          line(tailX, tailY, headX, headY, 1.7 * scale, burst.colors[1], .84);
          line(headX, headY + 3, headX, headY, 2.9 * scale, "#fff4c5", .97);
          continue;
        }

        const time = age - burst.rise;
        const distance = (t: number) => (1 - Math.exp(-1.65 * t)) / 1.65;
        const front = distance(time);
        const fall = 34 * time * time;
        for (const spark of burst.sparks) {
          if (time >= spark.life) continue;
          const behindTime = Math.max(0, time - spark.trail);
          const behind = distance(behindTime);
          const tailFall = 34 * behindTime * behindTime;
          const headX = x + spark.vx * front * scale;
          const headY = y + (spark.vy * front + fall) * scale;
          const tailX = x + spark.vx * behind * scale;
          const tailY = y + (spark.vy * behind + tailFall) * scale;
          const alpha = (1 - time / spark.life) ** 1.2;
          line(tailX, tailY, headX, headY, 3.1 * scale, spark.color, alpha * .24);
          line(tailX, tailY, headX, headY, 1.25 * scale, spark.color, alpha * .92);
        }
      }
      ctx.globalAlpha = 1;
    }

    function resize() {
      const bounds = frameCanvas.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      scale = Math.min(width / 410, height / 280, 1.4);
      const resolution = Math.min(window.devicePixelRatio || 1, 2);
      frameCanvas.width = Math.max(1, Math.round(width * resolution));
      frameCanvas.height = Math.max(1, Math.round(height * resolution));
      ctx.setTransform(resolution, 0, 0, resolution, 0, 0);
      ctx.lineCap = "round";
      draw((performance.now() - start) / 1000);
    }

    function tick(timestamp: number) {
      draw((timestamp - start) / 1000);
      if (!motion.matches && timestamp - start < durationMs) frame = requestAnimationFrame(tick);
    }

    function syncMotion() {
      cancelAnimationFrame(frame);
      if (motion.matches) draw(0);
      else frame = requestAnimationFrame(tick);
    }

    resize();
    syncMotion();
    window.addEventListener("resize", resize);
    motion.addEventListener("change", syncMotion);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      motion.removeEventListener("change", syncMotion);
    };
  }, [durationMs]);

  return <canvas ref={canvas} className="header-fireworks" aria-hidden="true" />;
}
