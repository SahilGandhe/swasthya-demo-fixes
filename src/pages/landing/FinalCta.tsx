import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';

const FOOTER_LINKS = [
  { href: '#platform', label: 'Platform' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#demo', label: 'Demo' },
  { href: '#ecosystem', label: 'Ecosystem' },
  { href: '#security', label: 'Security' },
  { href: '#faq', label: 'FAQ' },
];

export const FinalCta: React.FC = () => {
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  return (
    <>
      <section aria-labelledby="cta-heading" className="relative overflow-hidden bg-[#123047] py-20 lg:py-28">
        <div aria-hidden="true" className="pointer-events-none absolute -left-32 top-0 h-[380px] w-[380px] rounded-full bg-[#35B8A3]/15 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-32 bottom-0 h-[380px] w-[380px] rounded-full bg-[#087F8C]/25 blur-3xl" />
        <motion.div
          initial={reduced ? {} : { opacity: 0, y: 24 }}
          whileInView={reduced ? {} : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="relative mx-auto max-w-3xl px-5 text-center lg:px-8"
        >
          <h2 id="cta-heading" className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Try the working demo
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-slate-300">
            Open any role workspace, upload a report, grant consent and watch the doctor's view
            change. No sign-up friction.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/login?tab=register')}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-semibold text-[#123047] shadow-lg transition-all hover:-translate-y-0.5 hover:bg-teal-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#123047]"
            >
              Get Started
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <a
              href="#platform"
              className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/5 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition-colors hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
            >
              Explore Platform
            </a>
          </div>
        </motion.div>
      </section>

      <footer className="border-t border-white/10 bg-[#0D2233] py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-6 px-5 lg:flex-row lg:justify-between lg:px-8">
          <div className="flex flex-col items-center gap-2 lg:items-start">
            <span className="rounded-lg bg-white/95 px-2 py-1">
              <BrandLogo variant="default" size="sm" />
            </span>
            <p className="font-serif text-sm italic tracking-wide text-teal-200/90">Aapka swasthya, aapke haath mein</p>
            <p className="text-xs text-slate-400">Consent-first health records · shared only when you say yes.</p>
          </div>
          <nav aria-label="Footer">
            <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-slate-300">
              {FOOTER_LINKS.map((l) => (
                <li key={l.href}>
                  <a href={l.href} className="transition-colors hover:text-teal-300">
                    {l.label}
                  </a>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="transition-colors hover:text-teal-300"
                >
                  Sign in
                </button>
              </li>
            </ul>
          </nav>
        </div>
        <div className="mx-auto mt-8 max-w-7xl border-t border-white/10 px-5 pt-6 lg:px-8">
          <p className="text-center text-xs text-slate-500">© 2026 SWASTHYA. All rights reserved.</p>
        </div>
      </footer>
    </>
  );
};
