import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { FileUp, KeyRound, QrCode, Stethoscope } from 'lucide-react';

const STEPS = [
  {
    icon: KeyRound,
    step: '01',
    title: 'Create your Health ID',
    body: 'Register in minutes and get a personal Health ID. Your vault starts empty and stays yours.',
  },
  {
    icon: FileUp,
    step: '02',
    title: 'Add records, from anywhere',
    body: 'Upload reports directly, or let the hospital and lab workspaces in this demo file records to your vault.',
  },
  {
    icon: QrCode,
    step: '03',
    title: 'Share with a scan and a yes',
    body: 'A doctor scans your dynamic QR or enters your Health ID, then requests consent. You approve by OTP (simulated in this demo), scoped and time-limited.',
  },
  {
    icon: Stethoscope,
    step: '04',
    title: 'Care with the full picture',
    body: 'The doctor sees only what you allowed, with source-cited AI assistance (simulated in this demo). Revoke anytime and access stops at once.',
  },
];

/** Static fanned stack of record cards: fixed layout, no rotation or floating motion. */
const StaticRecordStack: React.FC = () => {
  const cards = [
    { label: 'Lab Report', meta: 'HbA1c panel · verified', placement: 'left-0 top-8 -rotate-6 opacity-80' },
    { label: 'Prescription', meta: 'Metformin 500mg · verified', placement: 'right-0 top-8 rotate-6 opacity-80' },
    { label: 'Discharge Summary', meta: 'Cardiology · verified', placement: 'left-1/2 top-0 z-10 -translate-x-1/2' },
  ];

  return (
    <div className="relative mx-auto h-72 w-full max-w-sm">
      {cards.map((c) => (
        <div
          key={c.label}
          className={`absolute h-48 w-64 rounded-2xl border border-white/50 bg-gradient-to-br from-white/95 to-[#E6F9F6]/90 p-5 shadow-xl shadow-teal-900/10 backdrop-blur ${c.placement}`}
        >
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#087F8C]">{c.label}</p>
          <p className="mt-2 text-sm font-semibold text-[#123047]">{c.meta}</p>
          <div className="mt-4 space-y-1.5">
            <div className="h-2 w-3/4 rounded bg-slate-200/80" />
            <div className="h-2 w-1/2 rounded bg-slate-200/80" />
            <div className="h-2 w-2/3 rounded bg-slate-200/80" />
          </div>
          <p className="absolute bottom-3 left-5 text-[10px] text-slate-400">Sample record</p>
        </div>
      ))}
      <p className="absolute inset-x-0 bottom-0 text-center text-xs text-slate-500">Sample records</p>
    </div>
  );
};

export const HowItWorks: React.FC = () => {
  const reduced = useReducedMotion();

  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="relative overflow-hidden py-20 lg:py-28">
      <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-[360px] w-[360px] rounded-full bg-[#35B8A3]/15 blur-3xl" />
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-14 px-5 lg:grid-cols-12 lg:px-8">
        <div className="lg:col-span-7">
          <motion.div
            initial={reduced ? {} : { opacity: 0, y: 24 }}
            whileInView={reduced ? {} : { opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          >
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#087F8C]">How it works</p>
            <h2 id="how-heading" className="mt-3 text-3xl font-bold tracking-tight text-[#123047] sm:text-4xl">
              From scattered files to shared clarity, in four steps
            </h2>
          </motion.div>

          <ol className="mt-10 space-y-6">
            {STEPS.map((s, i) => (
              <motion.li
                key={s.step}
                initial={reduced ? {} : { opacity: 0, x: -22 }}
                whileInView={reduced ? {} : { opacity: 1, x: 0 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ duration: 0.5, delay: 0.07 * i, ease: [0.22, 1, 0.36, 1] }}
                className="flex gap-4"
              >
                <div className="flex flex-col items-center">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#087F8C] to-[#35B8A3] text-white shadow-md shadow-teal-900/20">
                    <s.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  {i < STEPS.length - 1 && <span className="mt-2 w-px flex-1 bg-gradient-to-b from-[#087F8C]/30 to-transparent" aria-hidden="true" />}
                </div>
                <div className="pb-2">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-[#087F8C]/70">Step {s.step}</p>
                  <h3 className="mt-1 text-base font-semibold text-[#123047]">{s.title}</h3>
                  <p className="mt-1 max-w-md text-sm leading-relaxed text-slate-600">{s.body}</p>
                </div>
              </motion.li>
            ))}
          </ol>
        </div>

        <motion.div
          initial={reduced ? {} : { opacity: 0, scale: 0.95 }}
          whileInView={reduced ? {} : { opacity: 1, scale: 1 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-5"
        >
          <StaticRecordStack />
        </motion.div>
      </div>
    </section>
  );
};
