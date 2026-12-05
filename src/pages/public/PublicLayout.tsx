import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Menu, X } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { useAuthStore } from '../../store/useAuthStore';

const LINKS = [
  { to: '/how-it-works', label: 'How it works' },
  { to: '/for-hospitals', label: 'For hospitals' },
  { to: '/digital-health-id', label: 'Digital Health ID' },
  { to: '/qr-health-access', label: 'QR Health Access' },
  { to: '/privacy-security', label: 'Privacy & Security' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
];

export const PublicLayout: React.FC = () => {
  const { user, token } = useAuthStore();
  const navigate = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [loc.pathname]);
  const home = user?.role === 'super_admin' ? '/super-admin' : '/patient';

  return (
    <div className="min-h-screen flex flex-col bg-[#F5FAFB] text-[#123047]">
      <header className="sticky top-0 z-40 px-3 pt-3">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white/85 px-4 shadow-[0_8px_30px_rgba(18,48,71,0.08)] backdrop-blur-md">
          <Link to="/" aria-label="SWASTHYA home"><BrandLogo variant="default" size="md" /></Link>
          <nav aria-label="Primary" className="hidden lg:flex items-center gap-1 text-sm font-medium text-slate-600">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} className={({ isActive }) => `whitespace-nowrap rounded-lg px-2.5 py-1.5 transition-colors hover:bg-[#E9F5F7] hover:text-[#087F8C] ${isActive ? 'bg-[#E9F5F7] text-[#087F8C]' : ''}`}>{l.label}</NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {user && token ? (
              <button onClick={() => navigate(home)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#066b76]"><LayoutDashboard className="h-3.5 w-3.5" /> Open dashboard</button>
            ) : (
              <>
                <Link to="/login" className="hidden sm:inline-block whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold text-[#123047] hover:bg-slate-100">Sign in</Link>
                <Link to="/login?tab=register" className="whitespace-nowrap rounded-lg bg-[#087F8C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#066b76]">Create account</Link>
              </>
            )}
            <button className="lg:hidden p-2 text-slate-700" onClick={() => setOpen(!open)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}>{open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}</button>
          </div>
        </div>
        {open && (
          <nav aria-label="Mobile" className="lg:hidden mx-auto mt-2 max-w-6xl rounded-2xl border border-slate-200 bg-white px-5 py-3 flex flex-col shadow-lg">
            {LINKS.map((l) => <NavLink key={l.to} to={l.to} className="py-3 text-sm font-medium text-slate-700 border-b border-slate-100 last:border-0">{l.label}</NavLink>)}
            {!(user && token) && <Link to="/login" className="py-3 text-sm font-medium text-[#087F8C]">Sign in</Link>}
          </nav>
        )}
      </header>

      <main className="flex-1"><Outlet /></main>

      {!(user && token) && (
        <section className="bg-white px-3 pb-10 pt-4">
          <div className="mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-[#123047] via-[#0d4a5c] to-[#087F8C] px-6 py-10 text-center text-white shadow-xl sm:py-14">
            <h2 className="text-2xl font-bold sm:text-3xl">Try SWASTHYA with sample data</h2>
            <p className="mx-auto mt-2 max-w-xl text-sm text-teal-50/90 sm:text-base">Make an account, get a Health ID, and create your first QR session in a few minutes.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link to="/login?tab=register" className="rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#123047] hover:bg-teal-50">Create your Health ID</Link>
              <Link to="/login" className="rounded-xl border border-white/40 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10">Sign in</Link>
            </div>
          </div>
        </section>
      )}

      <footer className="bg-[#123047] text-slate-300">
        <div className="mx-auto max-w-6xl px-5 py-10 grid gap-8 sm:grid-cols-3">
          <div>
            <BrandLogo variant="light" size="md" />
            <p className="mt-3 text-sm text-slate-400 max-w-xs">Your health records and a Health ID you control. Share only what you choose, for a short time.</p>
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Product</p>
            <ul className="mt-3 space-y-2 text-sm">
              {LINKS.slice(0, 5).map((l) => <li key={l.to}><Link className="hover:text-white" to={l.to}>{l.label}</Link></li>)}
            </ul>
          </div>
          <div>
            <p className="text-sm font-semibold text-white">Legal</p>
            <ul className="mt-3 space-y-2 text-sm">
              <li><Link className="hover:text-white" to="/privacy-policy">Privacy policy</Link></li>
              <li><Link className="hover:text-white" to="/terms">Terms of use</Link></li>
              <li><Link className="hover:text-white" to="/contact">Contact</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <p className="mx-auto max-w-6xl px-5 py-4 text-xs text-slate-400">SWASTHYA is a personal health record tool. It does not give medical advice, diagnosis or treatment, and it is not an emergency service. In an emergency, call your local emergency number.</p>
        </div>
      </footer>
    </div>
  );
};
