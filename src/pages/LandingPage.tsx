import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useReducedMotion } from 'motion/react';
import { Building2, Stethoscope, User } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore, type AuthUser, type UserRole } from '../store/useAuthStore';
import { LandingNav } from './landing/Nav';
import { Hero } from './landing/Hero';
import { ProblemFilm } from './landing/ProblemFilm';
import { Platform } from './landing/Platform';
import { Features } from './landing/Features';
import { HowItWorks } from './landing/HowItWorks';
import { DemoSection } from './landing/DemoSection';
import { ValueSplit } from './landing/ValueSplit';
import { Ecosystem } from './landing/Ecosystem';
import { Security } from './landing/Security';
import { Faq } from './landing/Faq';
import { FinalCta } from './landing/FinalCta';

const ROLE_HOME: Record<UserRole, string> = {
  patient: '/patient',
  doctor: '/doctor',
  hospital_admin: '/hospital',
  lab_admin: '/lab',
  super_admin: '/super-admin',
};

const DEMO_ROLES: Array<{
  role: UserRole;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { role: 'patient', label: 'Patient', icon: User },
  { role: 'doctor', label: 'Doctor', icon: Stethoscope },
  { role: 'hospital_admin', label: 'Hospital Staff', icon: Building2 },
];

export const LandingPage: React.FC = () => {
  const { setAuth, pushToast } = useAuthStore();
  const navigate = useNavigate();
  useReducedMotion();
  const [enteringRole, setEnteringRole] = useState<UserRole | null>(null);

  const handleRoleDemoEntry = async (role: UserRole) => {
    setEnteringRole(role);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setAuth(res.token, res.user);
      navigate(ROLE_HOME[res.user.role]);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to enter demo workspace.');
    } finally {
      setEnteringRole(null);
    }
  };

  const scrollToDemo = () => {
    document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen bg-[#EFF8FA] text-[#123047]">
      <LandingNav />
      <main>
        <Hero onWatchDemo={scrollToDemo} />

        {/* Instant demo entry */}
        <section aria-label="Enter the live demo" className="relative -mt-10 pb-4">
          <div className="mx-auto max-w-4xl px-5 lg:px-8">
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/60 bg-white/80 px-6 py-5 shadow-xl shadow-teal-900/10 backdrop-blur-md sm:flex-row sm:justify-between">
              <p className="text-sm font-medium text-slate-700">
                Skip the tour and open a live workspace:
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {DEMO_ROLES.map((r) => (
                  <button
                    key={r.role}
                    type="button"
                    disabled={enteringRole !== null}
                    onClick={() => handleRoleDemoEntry(r.role)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#123047] transition-all hover:-translate-y-0.5 hover:border-[#087F8C]/50 hover:text-[#06636D] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#06636D]"
                  >
                    <r.icon className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
                    {enteringRole === r.role ? 'Opening…' : r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <ProblemFilm />
        <Platform />
        <Features />
        <HowItWorks />
        <DemoSection />
        <ValueSplit />
        <Ecosystem />
        <Security />
        <Faq />
        <FinalCta />
      </main>
    </div>
  );
};
