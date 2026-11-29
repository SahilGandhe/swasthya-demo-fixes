import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Handshake, ShieldQuestion } from 'lucide-react';
import { NetworkCanvas } from './NetworkCanvas';

/**
 * Partners & Network, kept honest: no verified partner affiliations or
 * network metrics have been provided for this demo, so this section shows
 * none - no logos, no numbers - and says exactly that.
 */
export const Ecosystem: React.FC = () => {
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
    <section id="ecosystem" aria-labelledby="ecosystem-heading" className="relative overflow-hidden bg-gradient-to-b from-[#EFF8FA] to-white py-20 lg:py-28">
      <NetworkCanvas className="absolute inset-0 h-full w-full opacity-40" />
      <div className="relative mx-auto max-w-7xl px-5 lg:px-8">
        <motion.div {...reveal(0)} className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#087F8C]">Partners &amp; network</p>
          <h2 id="ecosystem-heading" className="mt-3 text-3xl font-bold tracking-tight text-[#123047] sm:text-4xl">
            Built for a connected health ecosystem
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-600">
            SWASTHYA is designed around the consent and interoperability ideas behind India's Ayushman
            Bharat Digital Mission (ABDM): a Health ID for every citizen, records that move with them, and
            verified registries for facilities and professionals. The demo's patient, doctor, hospital and lab
            workspaces model how those pieces would connect.
          </p>
        </motion.div>

        <div className="mx-auto mt-12 grid max-w-4xl gap-4 sm:grid-cols-2">
          <motion.div
            {...reveal(0.05)}
            className="rounded-2xl border border-white/60 bg-white/75 p-6 shadow-lg shadow-teal-900/5 backdrop-blur"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E6F9F6] text-[#087F8C]">
              <Handshake className="h-5 w-5" aria-hidden="true" />
            </span>
            <h3 className="mt-4 text-base font-semibold text-[#123047]">Where partners will appear</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              When hospitals, laboratories and other providers formally come on board, their names, logos and
              verified network metrics belong here - published only once they are verified.
            </p>
          </motion.div>

          <motion.div
            {...reveal(0.1)}
            className="rounded-2xl border border-amber-200/70 bg-amber-50/80 p-6 shadow-lg shadow-amber-900/5 backdrop-blur"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <ShieldQuestion className="h-5 w-5" aria-hidden="true" />
            </span>
            <h3 className="mt-4 text-base font-semibold text-amber-900">Straight talk, today</h3>
            <p className="mt-2 text-sm leading-relaxed text-amber-900/90">
              No verified partner affiliations or network metrics have been provided for this demo, so this
              section shows none. No logos and no numbers are displayed, because none have been verified for
              this product.
            </p>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
