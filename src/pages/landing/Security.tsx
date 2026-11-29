import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Fingerprint, History, KeyRound, Lock, ShieldCheck, Timer } from 'lucide-react';

const SECURITY_ITEMS = [
  {
    icon: KeyRound,
    title: 'OTP-verified consent',
    body: 'A doctor request only becomes access after the patient approves it with a one-time code. Wrong codes lock out quickly. OTP delivery is simulated in this demo.',
  },
  {
    icon: ShieldCheck,
    title: 'Consent enforced on every read',
    body: 'Access checks run on every record, summary and signed link. The automated suite proves a doctor without consent gets 403, every time.',
  },
  {
    icon: Fingerprint,
    title: 'Tamper-evident records',
    body: 'Every stored document carries a SHA-256 hash, so a changed file no longer matches its record.',
  },
  {
    icon: Timer,
    title: 'Expiring dynamic QR',
    body: 'The sharing QR regenerates and expires every 5 minutes, so a photographed code stops working on its own.',
  },
  {
    icon: History,
    title: 'Audit trail by default',
    body: 'Grants, revocations and record views are logged and visible to the patient in their workspace.',
  },
  {
    icon: Lock,
    title: 'Hardened transport & headers',
    body: 'Served over HTTPS with strict security headers, request throttling and role-based access control on every API route.',
  },
];

export const Security: React.FC = () => {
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
    <section id="security" aria-labelledby="security-heading" className="bg-white py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-5 lg:px-8">
        <motion.div {...reveal(0)} className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#087F8C]">Security & privacy</p>
          <h2 id="security-heading" className="mt-3 text-3xl font-bold tracking-tight text-[#123047] sm:text-4xl">
            Records are shared only with the patient's consent
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-600">
            Consent controls who can open a record, and it is enforced in code, not just promised on this page.
          </p>
        </motion.div>

        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {SECURITY_ITEMS.map((s, i) => (
            <motion.div
              key={s.title}
              {...reveal(0.05 * i)}
              className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-white to-[#F7FCFC] p-6 shadow-sm transition-all hover:-translate-y-1 hover:shadow-lg hover:shadow-teal-900/10"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#123047] text-teal-300">
                <s.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 text-base font-semibold text-[#123047]">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{s.body}</p>
            </motion.div>
          ))}
        </div>

        <motion.div
          {...reveal(0.2)}
          className="mx-auto mt-10 max-w-3xl rounded-2xl border border-slate-200 bg-[#EFF8FA] p-5 text-center"
        >
          <p className="text-sm leading-relaxed text-slate-700">
            Honest demo boundaries: the AI assistant and SMS delivery are simulated in this build, storage
            is a single-node database, and break-glass emergency access is deliberately disabled while its
            policy is reviewed. Formal security, clinical and DPDP/ABDM review comes before any real patient
            data.
          </p>
        </motion.div>
      </div>
    </section>
  );
};
