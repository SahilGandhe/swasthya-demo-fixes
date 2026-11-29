import React, { useRef, useState } from 'react';

/**
 * A card that tilts in 3D toward the pointer (rotateX/rotateY) and settles
 * back smoothly on leave. No tilt when the user prefers reduced motion.
 */
export const TiltCard: React.FC<{
  className?: string;
  maxTilt?: number;
  children: React.ReactNode;
}> = ({ className, maxTilt = 7, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [style, setStyle] = useState<React.CSSProperties>({});

  const onMove = (e: React.PointerEvent) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setStyle({
      transform: `rotateX(${(-py * maxTilt).toFixed(2)}deg) rotateY(${(px * maxTilt).toFixed(2)}deg) translateZ(0)`,
      transition: 'transform 60ms linear',
    });
  };

  const onLeave = () => {
    setStyle({ transform: 'rotateX(0deg) rotateY(0deg)', transition: 'transform 450ms cubic-bezier(0.22, 1, 0.36, 1)' });
  };

  return (
    <div style={{ perspective: '900px' }} className="h-full">
      <div
        ref={ref}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        style={{ transformStyle: 'preserve-3d', willChange: 'transform', ...style }}
        className={className}
      >
        {children}
      </div>
    </div>
  );
};
