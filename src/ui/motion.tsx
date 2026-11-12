import { useEffect, useRef } from "react";

export function AmbientBackground({ paused, theme }: { paused: boolean; theme: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, context = canvas.getContext("2d");
    if (!context) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0, last = 0, width = 0, height = 0;
    let ink = "";
    const paint = (time: number) => {
      context.clearRect(0, 0, width, height);
      context.strokeStyle = ink;
      context.lineWidth = 1;
      const gutter = Math.max(10, Math.min(72, (width - 1360) / 2));
      for (const side of [0, 1]) for (let strand = 0; strand < 3; strand++) {
        context.beginPath();
        for (let y = 0; y <= height + 12; y += 12) {
          const drift = Math.sin(y / 210 + time / 6500 + strand) * gutter * 0.2;
          const edge = gutter * (0.25 + strand * 0.22) + drift;
          const x = side ? width - edge : edge;
          if (!y) context.moveTo(x, y); else context.lineTo(x, y);
        }
        context.stroke();
      }
    };
    const tick = (time: number) => {
      if (time - last >= 40) { paint(time); last = time; }
      frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      paint(0);
      if (!paused && !reduced.matches && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const resize = () => {
      const ratio = Math.min(devicePixelRatio, 1.5);
      width = innerWidth; height = innerHeight;
      canvas.width = width * ratio; canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0); sync();
    };
    frame = requestAnimationFrame(() => {
      ink = getComputedStyle(document.documentElement).getPropertyValue("--color-ambient").trim();
      resize();
    });
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", sync);
    reduced.addEventListener("change", sync);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", sync);
      reduced.removeEventListener("change", sync);
    };
  }, [paused, theme]);
  return <canvas ref={ref} className="ambient-background" aria-hidden="true" />;
}
