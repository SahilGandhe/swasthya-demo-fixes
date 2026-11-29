import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, Play } from 'lucide-react';
import { NetworkCanvas } from './NetworkCanvas';
import { HeroVisual } from './HeroVisual';

const TRUST_POINTS = [
  'Consent-scoped access, OTP-verified (simulated in demo)',
  'SHA-256 tamper-evident record hashing',
  'Dynamic QR that expires every 5 minutes',
  'Audit trail of record views, uploads and consent changes',
];

export const Hero: React.FC<{ onWatchDemo: () => void }> = ({ onWatchDemo }) => {
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const rise = (delay: number) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 26 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.65, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <section id="top" aria-labelledby="hero-heading" className="relative overflow-hidden">
      {/* soft gradient blobs */}
      <div aria-hidden="true" className="pointer-events-none absolute -left-40 -top-40 h-[480px] w-[480px] rounded-full bg-[#35B8A3]/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-40 top-24 h-[420px] w-[420px] rounded-full bg-[#087F8C]/15 blur-3xl" />
      <NetworkCanvas className="absolute inset-0 h-full w-full opacity-70" />

      <div className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-14 px-5 pb-24 pt-16 lg:grid-cols-12 lg:px-8 lg:pb-32 lg:pt-24">
        <div className="lg:col-span-6">
          <motion.p
            {...rise(0)}
            className="inline-flex items-center gap-2 rounded-full border border-[#087F8C]/20 bg-white/70 px-3.5 py-1.5 text-xs font-semibold text-[#06636D] shadow-sm backdrop-blur"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
            Consent-first health records · Live demo
          </motion.p>

          <motion.h1
            {...rise(0.08)}
            id="hero-heading"
            className="mt-5 max-w-xl text-4xl font-bold leading-[1.08] tracking-tight text-[#123047] sm:text-5xl lg:text-[56px]"
          >
            Every medical record. One secure Health ID.{' '}
            <span className="bg-gradient-to-r from-[#087F8C] to-[#35B8A3] bg-clip-text text-transparent">
              Shared only when you say yes.
            </span>
          </motion.h1>

          <motion.p {...rise(0.16)} className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
            SWASTHYA keeps the reports, prescriptions and scans you upload from any hospital or lab in one
            patient-owned vault, with time-bound QR sharing, OTP-verified consent (simulated in this demo),
            and source-cited AI summaries (simulated in this demo) that never replace the original report.
          </motion.p>

          <motion.div {...rise(0.24)} className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/login?tab=register')}
              className="inline-flex items-center gap-2 rounded-xl bg-[#087F8C] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-teal-900/25 transition-all hover:-translate-y-0.5 hover:bg-[#06636D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06636D] focus-visible:ring-offset-2"
            >
              Get Started
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <a
              href="#platform"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white/70 px-6 py-3 text-sm font-semibold text-[#123047] backdrop-blur transition-all hover:-translate-y-0.5 hover:border-[#087F8C]/40 hover:text-[#06636D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06636D] focus-visible:ring-offset-2"
            >
              Explore Platform
            </a>
            <button
              type="button"
              onClick={onWatchDemo}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-[#06636D] transition-colors hover:bg-[#E6F9F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06636D]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#087F8C] text-white" aria-hidden="true">
                <Play className="h-3.5 w-3.5 fill-current" />
              </span>
              Watch the demo
            </button>
          </motion.div>

          <motion.ul {...rise(0.32)} className="mt-9 grid max-w-xl grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
            {TRUST_POINTS.map((point) => (
              <li key={point} className="flex items-start gap-2 text-sm text-slate-600">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#087F8C]" aria-hidden="true" />
                {point}
              </li>
            ))}
          </motion.ul>
        </div>

        <motion.div {...rise(0.2)} className="relative lg:col-span-6">
          <img
            src="/landing/hero-visual.webp"
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="pointer-events-none absolute -top-16 right-0 -z-10 w-3/4 rounded-3xl opacity-50 blur-[1px]"
          />
          <HeroVisual />
        </motion.div>
      </div>
    </section>
  );
};
