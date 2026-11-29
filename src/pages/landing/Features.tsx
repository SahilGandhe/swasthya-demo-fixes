import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  FileSearch,
  Globe2,
  History,
  Languages,
  QrCode,
  ScanLine,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

const FEATURES = [
  {
    icon: QrCode,
    title: 'Dynamic Health ID & QR',
    body: 'A time-bound QR that expires every 5 minutes and can be refreshed anytime. A Health ID alone never opens records.',
  },
  {
    icon: ShieldCheck,
    title: 'Granular consent grants',
    body: 'Share by category or by single document, with a time limit. Revoking cuts access immediately, even for links already issued.',
  },
  {
    icon: Sparkles,
    title: 'Source-cited AI summaries',
    body: 'AI summaries link every fact back to the original record and abstain honestly when the AI service is unavailable.',
  },
  {
    icon: FileSearch,
    title: 'On-device OCR',
    body: 'Uploaded report photos are text-extracted locally on the server. No document is sent to an external OCR service.',
  },
  {
    icon: ScanLine,
    title: 'Cross-lab trend comparison',
    body: 'Compare biomarkers across labs and time, with method and reference ranges kept visible so trends stay honest.',
  },
  {
    icon: History,
    title: 'Complete audit trail',
    body: 'Record views, uploads, grants and revocations are recorded. Patients can see exactly who accessed what, and when.',
  },
  {
    icon: Languages,
    title: 'Multilingual by design',
    body: 'The workspace ships in English plus 10 Indian languages, so records stay usable across families and staff.',
  },
  {
    icon: Globe2,
    title: 'Keypad-phone reach',
    body: 'Patients without smartphones can be reached through their SMS patient ID, simulated in this demo build.',
  },
];

export const Features: React.FC = () => {
  const reduced = useReducedMotion();

  return (
    <section aria-labelledby="features-heading" className="relative bg-gradient-to-b from-white to-[#EFF8FA] py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-5 lg:px-8">
        <motion.div
          initial={reduced ? {} : { opacity: 0, y: 24 }}
          whileInView={reduced ? {} : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto max-w-2xl text-center"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#087F8C]">Key features</p>
          <h2 id="features-heading" className="mt-3 text-3xl font-bold tracking-tight text-[#123047] sm:text-4xl">
            Built for trust, not just storage
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-600">
            Each feature below is live in the demo you can open today, exercised by an automated test suite
            on every change.
          </p>
        </motion.div>

        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, i) => (
            <motion.div
              key={f.title}
              initial={reduced ? {} : { opacity: 0, y: 22 }}
              whileInView={reduced ? {} : { opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, delay: 0.05 * (i % 4), ease: [0.22, 1, 0.36, 1] }}
              className="group rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:-translate-y-1 hover:border-[#087F8C]/30 hover:shadow-lg hover:shadow-teal-900/10"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E6F9F6] text-[#087F8C] transition-colors group-hover:bg-[#087F8C] group-hover:text-white">
                <f.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-sm font-semibold text-[#123047]">{f.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-slate-600">{f.body}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
};
