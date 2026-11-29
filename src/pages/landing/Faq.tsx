import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ChevronDown } from 'lucide-react';

const FAQS = [
  {
    q: 'Is my real medical data on this site?',
    a: 'No. This public demo runs entirely on synthetic, fictional patient profiles and reports. It exists to show how the platform works before any real patient data is ever allowed in.',
  },
  {
    q: 'Does a Health ID or QR code alone give a doctor my records?',
    a: 'No. Identification and access are separate. A Health ID or scanned QR only finds your profile. Records open only after you approve a consent request by OTP, scoped to the categories or documents you choose. OTP delivery is simulated in this demo.',
  },
  {
    q: 'What happens when I revoke consent?',
    a: 'Access stops immediately, including for document links that were already shared. The automated test suite verifies this on every change.',
  },
  {
    q: 'Do the AI summaries replace my doctor?',
    a: 'No. Summaries are assistive, cite the exact source record for every fact, and the original report always stays the source of truth. When the AI service is unavailable, the platform says so instead of guessing. In this demo build the summaries are simulated.',
  },
  {
    q: 'What about family members who use a keypad phone?',
    a: 'The platform is designed to reach them through an SMS patient ID, so a doctor can request consent without the patient needing a smartphone. SMS delivery is simulated in this demo build.',
  },
  {
    q: 'Where is the demo hosted and what does it cost?',
    a: 'It runs on a free trial of managed hosting with a single-node database, which is fine for evaluation but not for production. The codebase records what still needs hardening before real use.',
  },
];

export const Faq: React.FC = () => {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" aria-labelledby="faq-heading" className="bg-gradient-to-b from-white to-[#EFF8FA] py-20 lg:py-28">
      <div className="mx-auto max-w-3xl px-5 lg:px-8">
        <motion.div
          initial={reduced ? {} : { opacity: 0, y: 24 }}
          whileInView={reduced ? {} : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="text-center"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#087F8C]">FAQ</p>
          <h2 id="faq-heading" className="mt-3 text-3xl font-bold tracking-tight text-[#123047] sm:text-4xl">
            Straight answers
          </h2>
        </motion.div>

        <div className="mt-10 space-y-3">
          {FAQS.map((f, i) => {
            const isOpen = open === i;
            return (
              <motion.div
                key={f.q}
                initial={reduced ? {} : { opacity: 0, y: 16 }}
                whileInView={reduced ? {} : { opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.3 }}
                transition={{ duration: 0.45, delay: 0.04 * i, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${i}`}
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-start text-sm font-semibold text-[#123047] transition-colors hover:bg-[#F7FCFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#06636D]"
                >
                  {f.q}
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#087F8C] transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                <div
                  id={`faq-panel-${i}`}
                  hidden={!isOpen}
                  className="px-5 pb-4 text-sm leading-relaxed text-slate-600"
                >
                  {f.a}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
