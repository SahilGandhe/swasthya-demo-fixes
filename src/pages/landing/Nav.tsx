import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion, useScroll, useSpring } from 'motion/react';
import { LayoutDashboard, Menu, X } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { useAuthStore } from '../../store/useAuthStore';

const NAV_LINKS = [
  { href: '#platform', label: 'Platform' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#demo', label: 'Demo' },
  { href: '#ecosystem', label: 'Partners' },
  { href: '#security', label: 'Security' },
  { href: '#faq', label: 'FAQ' },
];

export const LandingNav: React.FC = () => {
  const navigate = useNavigate();
  const { user, token } = useAuthStore();
  const shouldReduceMotion = useReducedMotion();
  const [menuOpen, setMenuOpen] = useState(false);

  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 180, damping: 28, restDelta: 0.001 });


  return (
    <header className="sticky top-0 z-40 border-b border-white/40 bg-white/70 backdrop-blur-xl">
      <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 lg:px-8">
        <a href="#top" className="shrink-0" aria-label="SWASTHYA home">
          <BrandLogo variant="default" size="md" />
        </a>

        <nav aria-label="Primary" className="hidden items-center gap-6 text-sm font-medium text-slate-600 lg:flex">
          {NAV_LINKS.map((l) => (
            <a key={l.href} href={l.href} className="whitespace-nowrap transition-colors hover:text-[#06636D]">
              {l.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">

          {user && token ? (
            <button
              type="button"
              onClick={() =>
                navigate(
                  { patient: '/patient', doctor: '/doctor', hospital_admin: '/hospital', lab_admin: '/lab', super_admin: '/super-admin' }[user.role]
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#06636D]"
            >
              <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
              Open Workspace
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="hidden px-2 py-1 text-sm font-medium text-slate-700 transition-colors hover:text-[#06636D] sm:inline-block"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => navigate('/login?tab=register')}
                className="rounded-lg bg-[#087F8C] px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-teal-900/20 transition-colors hover:bg-[#06636D]"
              >
                Get Started
              </button>
            </>
          )}

          <button
            type="button"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white/70 p-2 text-slate-700 lg:hidden"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>

        {!shouldReduceMotion && (
          <motion.div
            style={{ scaleX }}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] origin-left bg-gradient-to-r from-[#087F8C] to-[#35B8A3]"
          />
        )}
      </div>

      {menuOpen && (
        <nav aria-label="Mobile" className="border-t border-slate-100 bg-white/95 px-5 py-3 backdrop-blur-xl lg:hidden">
          <ul className="space-y-1 text-sm font-medium text-slate-700">
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  onClick={() => setMenuOpen(false)}
                  className="block rounded-lg px-2 py-2 transition-colors hover:bg-[#EFF8FA] hover:text-[#06636D]"
                >
                  {l.label}
                </a>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="block w-full rounded-lg px-2 py-2 text-start transition-colors hover:bg-[#EFF8FA] hover:text-[#06636D]"
              >
                Sign in
              </button>
            </li>
          </ul>
        </nav>
      )}
    </header>
  );
};
