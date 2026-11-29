import React, { useEffect, useRef } from 'react';

type Node = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  pulse: number;
};

/**
 * Lightweight canvas of connected network nodes (patients, hospitals, labs)
 * that reacts to pointer movement and clicks. Renders a single static frame
 * when the user prefers reduced motion.
 */
export const NetworkCanvas: React.FC<{ className?: string }> = ({ className }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;
    let raf = 0;
    const pointer = { x: -9999, y: -9999 };
    const ripples: Array<{ x: number; y: number; r: number; a: number }> = [];
    let nodes: Node[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(18, Math.min(46, Math.floor((width * height) / 26000)));
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.22,
        vy: (Math.random() - 0.5) * 0.22,
        r: 1.6 + Math.random() * 2.2,
        pulse: Math.random() * Math.PI * 2,
      }));
      if (reduced) drawStatic();
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, width, height);
      linkPass();
      for (const n of nodes) dot(n.x, n.y, n.r + 0.6, 0.5);
    };

    const dot = (x: number, y: number, r: number, alpha: number) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(8, 127, 140, ${alpha})`;
      ctx.fill();
    };

    const linkPass = () => {
      const max = 130;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d = Math.hypot(dx, dy);
          if (d < max) {
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.strokeStyle = `rgba(8, 127, 140, ${0.16 * (1 - d / max)})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }
    };

    const step = () => {
      ctx.clearRect(0, 0, width, height);
      for (const n of nodes) {
        // gentle attraction toward the pointer
        const pdx = pointer.x - n.x;
        const pdy = pointer.y - n.y;
        const pd = Math.hypot(pdx, pdy);
        if (pd < 180 && pd > 0.001) {
          n.vx += (pdx / pd) * 0.012;
          n.vy += (pdy / pd) * 0.012;
        }
        n.vx = Math.max(-0.45, Math.min(0.45, n.vx));
        n.vy = Math.max(-0.45, Math.min(0.45, n.vy));
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < -20) n.x = width + 20;
        if (n.x > width + 20) n.x = -20;
        if (n.y < -20) n.y = height + 20;
        if (n.y > height + 20) n.y = -20;
        n.pulse += 0.02;
      }
      linkPass();
      for (const n of nodes) {
        const glow = 0.45 + Math.sin(n.pulse) * 0.2;
        dot(n.x, n.y, n.r + Math.sin(n.pulse) * 0.5 + 0.6, glow);
      }
      // click ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += 2.4;
        rp.a *= 0.94;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(8, 127, 140, ${rp.a})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        if (rp.a < 0.02) ripples.splice(i, 1);
      }
      raf = requestAnimationFrame(step);
    };

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
    };
    const onLeave = () => {
      pointer.x = -9999;
      pointer.y = -9999;
    };
    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      ripples.push({ x: e.clientX - rect.left, y: e.clientY - rect.top, r: 4, a: 0.35 });
    };

    resize();
    window.addEventListener('resize', resize);
    const host = canvas.parentElement ?? canvas;
    if (!reduced) {
      host.addEventListener('pointermove', onMove);
      host.addEventListener('pointerleave', onLeave);
      host.addEventListener('click', onClick);
      raf = requestAnimationFrame(step);
    }

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('click', onClick);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className ?? 'absolute inset-0 h-full w-full'}
    />
  );
};
