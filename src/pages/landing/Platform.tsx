import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Building2, FlaskConical, FolderLock, HeartPulse, LayoutDashboard, Stethoscope } from 'lucide-react';
import { TiltCard } from './TiltCard';

const PILLARS = [
  {
    icon: FolderLock,
    title: 'One patient-owned vault',
    body: 'Every report, prescription and scan lands in a single secure vault that belongs to the patient, not to any one hospital.',
  },
  {
    icon: HeartPulse,
    title: 'Controlled, consent-first sharing',
    body: 'A dynamic Health ID QR and patient-approved grants decide exactly who sees what, for how long, down to a single document. OTP checks are simulated in this demo.',
  },
  {
    icon: LayoutDashboard,
    title: 'Clarity for every role',
    body: 'Patients, doctors, hospitals and labs each get a focused workspace built around the same consent-gated record base.',
  },
];

const MOCKUPS = [
  {
    id: 'patient',
    label: 'Patient Overview',
    icon: HeartPulse,
    src: '/landing/shots/patient-dashboard.webp',
    alt: 'Patient overview dashboard showing verified records, Health ID QR and AI health summary with synthetic demo data',
    caption: 'The patient overview: verified records, a dynamic Health ID and a source-cited AI summary (simulated in this demo), in one place.',
  },
  {
    id: 'vault',
    label: 'Medical Vault',
    icon: FolderLock,
    src: '/landing/shots/patient-vault.webp',
    alt: 'Medical vault listing stored medical reports with categories and verification status',
    caption: 'The vault: every stored document with its category, source and verification status.',
  },
  {
    id: 'doctor',
    label: 'Doctor Clinical Desk',
    icon: Stethoscope,
    src: '/landing/shots/doctor-dashboard.webp',
    alt: 'Doctor clinical workspace with patient identification and consent gate',
    caption: 'The clinical desk: identification by QR or Health ID, with a consent gate before any record opens.',
  },
  {
    id: 'hospital',
    label: 'Hospital & Lab Ops',
    icon: Building2,
    src: '/landing/shots/hospital-dashboard.webp',
    alt: 'Hospital operations dashboard with intake and clinician onboarding',
    caption: 'Hospital operations: interoperable intake, verified uploads and clinician onboarding with strict roles.',
  },
];

export const Platform: React.FC = () => {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const current = MOCKUPS[active];

  const reveal = (delay = 0) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 24 },
          whileInView: { opacity: 1, y: 0 },
          viewport: { once: true, amount: 0.2 },
          transition: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <section id="platform" aria-labelledby="platform-heading" className="relative py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-5 lg:px-8">
        <motion.div {...reveal()} className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#087F8C]">The platform</p>
          <h2 id="platform-heading" className="mt-3 text-3xl font-bold tracking-tight text-[#123047] sm:text-4xl">
            What SWASTHYA does
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-600">
            A connected record layer for patients and care teams. Everything below is the actual product,
            captured live from the running demo.
          </p>
        </motion.div>

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
          {PILLARS.map((p, i) => (
            <motion.div key={p.title} {...reveal(0.06 * i)}>
              <TiltCard className="h-full rounded-2xl border border-white/60 bg-white/70 p-6 shadow-lg shadow-teal-900/5 backdrop-blur">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#087F8C] to-[#35B8A3] text-white shadow-md shadow-teal-900/20">
                  <p.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-[#123047]">{p.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{p.body}</p>
              </TiltCard>
            </motion.div>
          ))}
        </div>

        {/* Real product mockups */}
        <motion.div {...reveal(0.1)} className="mt-16">
          <div className="flex flex-wrap items-center justify-center gap-2" role="tablist" aria-label="Product areas">
            {MOCKUPS.map((m, i) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={active === i}
                type="button"
                onClick={() => setActive(i)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06636D] ${
                  active === i
                    ? 'border-[#087F8C] bg-[#087F8C] text-white shadow-md shadow-teal-900/20'
                    : 'border-slate-200 bg-white/70 text-slate-600 hover:border-[#087F8C]/40 hover:text-[#06636D]'
                }`}
              >
                <m.icon className="h-3.5 w-3.5" aria-hidden="true" />
                {m.label}
              </button>
            ))}
          </div>

          <div className="mx-auto mt-8 max-w-4xl">
            <TiltCard maxTilt={4} className="rounded-2xl border border-white/60 bg-white/80 p-2 shadow-2xl shadow-teal-900/10 backdrop-blur">
              <div className="flex items-center gap-1.5 px-3 pb-2 pt-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-300" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
                <span className="ml-3 hidden h-5 flex-1 items-center rounded-md bg-slate-100 px-2 text-[10px] text-slate-400 sm:flex">
                  live demo
                </span>
              </div>
              <img
                key={current.id}
                src={current.src}
                alt={current.alt}
                className="w-full rounded-xl border border-slate-200/70"
                loading="lazy"
                width={1356}
                height={847}
              />
            </TiltCard>
            <p className="mt-4 text-center text-sm text-slate-600">
              <FlaskConical className="mr-1.5 inline h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
              {current.caption}
            </p>
          </div>
        </motion.div>
      </div>
    </section>
  );
};
