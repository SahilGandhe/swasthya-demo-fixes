import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, HeartPulse, Stethoscope } from 'lucide-react';
import { TiltCard } from './TiltCard';

const PATIENT_POINTS = [
  'No more carrying files: every record travels with your Health ID.',
  'You decide who sees what, down to a single report, and for how long.',
  'Understand trends in plain language, with the original report one tap away.',
  'Reachable even on a keypad phone through your SMS patient ID (simulated in demo).',
];

const PRO_POINTS = [
  'Start every consult with the full, verified history instead of a blank page.',
  'Consent and OTP checks are built in (OTP simulated in demo), so access stays defensible.',
  'Source-cited AI summaries (simulated in demo) speed up review without inventing facts.',
  'Cross-lab comparisons keep methods and reference ranges in view.',
];

export const ValueSplit: React.FC = () => {
  const reduced = useReducedMotion();
  const reveal = (delay: number) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 24 },
          whileInView: { opacity: 1, y: 0 },
          viewport: { once: true, amount: 0.2 },
          transition: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <section aria-labelledby="value-heading" className="py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-5 lg:px-8">
        <motion.div {...reveal(0)} className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#087F8C]">Who it helps</p>
          <h2 id="value-heading" className="mt-3 text-3xl font-bold tracking-tight text-[#123047] sm:text-4xl">
            Value on both sides of the consultation
          </h2>
        </motion.div>

        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <motion.div {...reveal(0.06)}>
            <TiltCard maxTilt={5} className="h-full rounded-3xl border border-white/60 bg-white/70 p-8 shadow-xl shadow-teal-900/5 backdrop-blur">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#087F8C] to-[#35B8A3] text-white shadow-md shadow-teal-900/20">
                <HeartPulse className="h-6 w-6" aria-hidden="true" />
              </span>
              <h3 className="mt-5 text-xl font-semibold text-[#123047]">For patients and families</h3>
              <ul className="mt-5 space-y-3.5">
                {PATIENT_POINTS.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-600">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#087F8C]" aria-hidden="true" />
                    {p}
                  </li>
                ))}
              </ul>
            </TiltCard>
          </motion.div>

          <motion.div {...reveal(0.12)}>
            <TiltCard maxTilt={5} className="h-full rounded-3xl border border-white/60 bg-white/70 p-8 shadow-xl shadow-teal-900/5 backdrop-blur">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#123047] to-[#087F8C] text-white shadow-md shadow-teal-900/20">
                <Stethoscope className="h-6 w-6" aria-hidden="true" />
              </span>
              <h3 className="mt-5 text-xl font-semibold text-[#123047]">For doctors, hospitals and labs</h3>
              <ul className="mt-5 space-y-3.5">
                {PRO_POINTS.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-600">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#087F8C]" aria-hidden="true" />
                    {p}
                  </li>
                ))}
              </ul>
            </TiltCard>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
