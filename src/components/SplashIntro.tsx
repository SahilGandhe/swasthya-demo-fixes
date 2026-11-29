import { useLayoutEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { BrandLogo } from './BrandLogo';

// Mounted once outside the router. A new document (including refresh) gets a
// new intro; client-side navigation never remounts or replays it.

// Deterministic scatter for the particle-converge effect, stable across renders.
const PARTICLES: Array<[number, number, number]> = Array.from({ length: 22 }, (_, i) => {
  const angle = (i / 22) * Math.PI * 2 + (i % 3) * 0.35;
  const radius = 92 + ((i * 37) % 68);
  return [Math.round(Math.cos(angle) * radius), Math.round(Math.sin(angle) * radius), (i * 41) % 200];
});

export function SplashIntro() {
  const [shell] = useState(() => document.getElementById('swasthya-splash'));
  const [active, setActive] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useLayoutEffect(() => {
    if (!shell) return;
    if (!active) {
      shell.remove();
      return;
    }
    const root = document.getElementById('root')!;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finish = () => setActive(false);
    const onEnd = (event: AnimationEvent) => {
      if (event.target === shell && event.animationName === 'swasthya-splash-reveal') finish();
    };
    const onPreferenceChange = () => { if (reducedMotion.matches) finish(); };
    const preventScroll = (event: Event) => event.preventDefault();
    root.inert = true;
    shell.classList.add('swasthya-splash-ready');
    shell.addEventListener('animationend', onEnd);
    shell.addEventListener('wheel', preventScroll, { passive: false });
    shell.addEventListener('touchmove', preventScroll, { passive: false });
    reducedMotion.addEventListener('change', onPreferenceChange);
    // Safety release for disabled/interrupted CSS animations or background tabs.
    const timeout = window.setTimeout(finish, 2400);
    return () => {
      root.inert = false;
      window.clearTimeout(timeout);
      shell.removeEventListener('animationend', onEnd);
      shell.removeEventListener('wheel', preventScroll);
      shell.removeEventListener('touchmove', preventScroll);
      reducedMotion.removeEventListener('change', onPreferenceChange);
    };
  }, [active, shell]);

  return active && shell ? createPortal(
    <div className="swasthya-splash-logo variant-particles">
      <>
          <div className="splash-flash" aria-hidden="true" />
          <div className="splash-particles" aria-hidden="true">
            {PARTICLES.map(([x, y, d], i) => (
              <span
                key={i}
                style={{ '--tx': `${x}px`, '--ty': `${y}px`, '--d': `${d}ms` } as CSSProperties}
              />
            ))}
          </div>
        </>
      <div className="splash-icon">
        <BrandLogo variant="light" size="lg" showWordmark={false} />
      </div>
      <div className="splash-wordmark">SWASTHYA</div>
    </div>, shell,
  ) : null;
}
