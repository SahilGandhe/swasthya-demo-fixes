import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { FileText, HeartPulse, QrCode, ShieldCheck } from 'lucide-react';

/**
 * Interactive 3D hero cluster: a central rotating digital health record
 * (click to flip between the record and its consent audit trail), floating
 * glass satellite cards, and a tilted real product mockup behind them.
 * All motion is disabled under prefers-reduced-motion.
 */
export const HeroVisual: React.FC = () => {
  const reduced = useReducedMotion();
  const [flipped, setFlipped] = useState(false);

  const float = (delay: number, dy = 10) =>
    reduced
      ? {}
      : {
          animate: { y: [0, -dy, 0] },
          transition: { duration: 5.5, repeat: Infinity, ease: 'easeInOut' as const, delay },
        };

  return (
    <div className="relative mx-auto flex min-h-[430px] w-full max-w-md items-center sm:block sm:min-h-0 lg:max-w-none" style={{ perspective: '1200px' }}>
      {/* Real product mockup, tilted in 3D behind the cards */}
      <motion.div
        initial={reduced ? {} : { opacity: 0, y: 30 }}
        animate={reduced ? {} : { opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full rounded-2xl border border-white/60 bg-white/70 p-2 shadow-2xl shadow-teal-900/10 backdrop-blur-md"
        style={{ transform: reduced ? undefined : 'rotateY(-9deg) rotateX(4deg)', transformStyle: 'preserve-3d' }}
      >
        <div className="flex items-center gap-1.5 px-3 pb-2 pt-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
          <span className="ml-3 hidden h-5 flex-1 items-center rounded-md bg-slate-100 px-2 text-[10px] text-slate-400 sm:flex">
            swasthya / patient overview
          </span>
        </div>
        <img
          src="/landing/shots/patient-dashboard.webp"
          alt="SWASTHYA patient overview dashboard with synthetic demo data"
          className="w-full rounded-xl border border-slate-200/70"
          loading="eager"
          width={1356}
          height={847}
        />
      </motion.div>

      {/* Central rotating health record card (click to flip) */}
      <motion.div
        {...float(0.4, 8)}
        className="absolute -bottom-6 left-0 w-44 cursor-pointer select-none sm:-bottom-10 sm:-left-8 sm:w-52"
        style={{ perspective: '800px' }}
      >
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          aria-pressed={flipped}
          aria-label="Digital health record card. Activate to flip between record and consent audit trail."
          className="block w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06636D] rounded-2xl"
        >
          <div
            className="relative h-60 w-full transition-transform duration-700 sm:h-64"
            style={{
              transformStyle: 'preserve-3d',
              transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
            }}
          >
            <div
              className="absolute inset-0 flex flex-col rounded-2xl border border-white/50 bg-gradient-to-br from-[#087F8C] to-[#123047] p-4 text-white shadow-xl shadow-teal-900/20"
              style={{ backfaceVisibility: 'hidden' }}
            >
              <div className="flex items-center justify-between">
                <FileText className="h-5 w-5 text-teal-200" aria-hidden="true" />
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium">Verified</span>
              </div>
              <p className="mt-3 text-[10px] uppercase tracking-widest text-teal-200">Digital Health Record</p>
              <p className="mt-1 text-sm font-semibold leading-snug">Annual Cardiometabolic Panel</p>
              <div className="mt-3 space-y-1.5 text-[11px] text-teal-100/90">
                <p>HbA1c 6.6% · improving</p>
                <p>Fasting glucose 112 mg/dL</p>
                <p>LDL 99 mg/dL · in range</p>
              </div>
              <p className="mt-auto pt-2 text-[10px] text-teal-200/80">
                Sample data · tap to see consent trail
              </p>
            </div>
            <div
              className="absolute inset-0 flex flex-col rounded-2xl border border-white/50 bg-white/85 p-4 shadow-xl shadow-teal-900/20 backdrop-blur-md"
              style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
            >
              <div className="flex items-center gap-1.5 text-[#06636D]">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <p className="text-[10px] font-semibold uppercase tracking-widest">Consent Audit Trail</p>
              </div>
              <ul className="mt-3 space-y-2 text-[11px] leading-snug text-slate-700">
                <li className="flex gap-1.5"><span className="text-emerald-600">✓</span> Dr. Meera Nair granted lab reports, 30 days</li>
                <li className="flex gap-1.5"><span className="text-emerald-600">✓</span> OTP verified at 10:42 AM</li>
                <li className="flex gap-1.5"><span className="text-emerald-600">✓</span> MetroPath imaging grant revoked</li>
              </ul>
              <p className="mt-auto pt-2 text-[10px] text-slate-500">
                Views and consent changes are logged · tap to flip back
              </p>
            </div>
          </div>
        </button>
      </motion.div>

      {/* Floating satellite cards */}
      <motion.div
        {...float(1.2, 12)}
        className="absolute -right-1 top-12 w-36 rounded-2xl border border-white/50 bg-white/75 p-3 shadow-lg shadow-teal-900/10 backdrop-blur-md sm:-right-6 sm:-top-6 sm:w-40"
      >
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F9F6]">
            <QrCode className="h-4 w-4 text-[#087F8C]" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[10px] font-semibold text-[#123047]">Dynamic Health ID</p>
            <p className="text-[9px] text-slate-500">Expires in 5:00 · refreshes</p>
          </div>
        </div>
      </motion.div>

      <motion.div
        {...float(2.1, 9)}
        className="absolute -left-1 top-10 w-36 rounded-2xl border border-white/50 bg-white/75 p-3 shadow-lg shadow-teal-900/10 backdrop-blur-md sm:-left-12 sm:top-6"
      >
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F9F6]">
            <ShieldCheck className="h-4 w-4 text-[#087F8C]" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[10px] font-semibold text-[#123047]">Consent Gate</p>
            <p className="text-[9px] leading-tight text-slate-500">No grant, no access</p>
          </div>
        </div>
      </motion.div>

      <motion.div
        {...float(2.9, 11)}
        className="absolute bottom-16 right-0 w-36 rounded-2xl border border-white/50 bg-white/75 p-3 shadow-lg shadow-teal-900/10 backdrop-blur-md sm:-bottom-4 sm:-right-4"
      >
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F9F6]">
            <HeartPulse className="h-4 w-4 text-[#087F8C]" aria-hidden="true" />
          </span>
          <div>
            <p className="text-[10px] font-semibold text-[#123047]">AI Summary · simulated</p>
            <p className="text-[9px] text-slate-500">Source-cited, non-diagnostic</p>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
