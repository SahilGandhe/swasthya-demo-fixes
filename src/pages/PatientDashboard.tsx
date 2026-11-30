import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, FileText, Loader2, QrCode, ShieldCheck, UserRound } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { fmtDate, type Profile } from '../lib/profile';

interface Doc { id: string; title: string; category: string; document_date: string }
const CAT = (c: string) => c.replace(/_/g, ' ').replace(/^./, (m) => m.toUpperCase());

const Tile: React.FC<{ to: string; icon: React.ComponentType<{ className?: string }>; title: string; text: string }> = ({ to, icon: Icon, title, text }) => (
  <Link to={to} className="group rounded-xl border border-slate-200 bg-white p-5 hover:border-[#087F8C] hover:shadow-sm transition">
    <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#E6F9F6] text-[#087F8C]"><Icon className="w-5 h-5" /></span>
    <p className="mt-3 text-sm font-semibold text-[#123047]">{title}</p>
    <p className="mt-1 text-xs text-slate-600">{text}</p>
  </Link>
);

export const PatientDashboard: React.FC = () => {
  const [p, setP] = useState<Profile | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([apiFetch<Profile>('/api/me/profile'), apiFetch<{ documents: Doc[] }>('/api/sharing/documents')])
      .then(([prof, d]) => { setP(prof); setDocs(d.documents.slice(0, 5)); })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your dashboard.'));
  }, []);

  if (error) return <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>;
  if (!p) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading</div>;

  const missing: string[] = [];
  if (!p.emergency_contact_name || !p.emergency_contact_phone) missing.push('an emergency contact');
  if (p.allergies.length === 0) missing.push('allergies (or leave empty if none)');
  const first = p.full_name.split(' ')[0];

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#123047]">Hello, {first}</h1>
        <p className="text-sm text-slate-600 mt-1">Health ID <span className="font-mono font-semibold text-[#04685A]">{p.health_id}</span></p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-xs text-slate-500">Records stored</p><p className="mt-1 text-2xl font-bold text-[#123047]">{p.document_count}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-xs text-slate-500">Active QR sessions</p><p className="mt-1 text-2xl font-bold text-[#123047]">{p.active_sharing_sessions}</p>
          <p className="text-xs text-slate-500 mt-1">{p.active_sharing_sessions === 0 ? 'Nobody can see your information right now.' : 'Someone with the link can open what you chose to share.'}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-xs text-slate-500">Blood group</p><p className="mt-1 text-2xl font-bold text-[#123047]">{p.blood_group}</p></div>
      </div>

      {missing.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Your profile is missing {missing.join(' and ')}. <Link to="/profile" className="font-semibold underline">Update your profile</Link>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Tile to="/vault" icon={FileText} title="My Records" text="Upload and view your documents." />
        <Tile to="/sharing" icon={QrCode} title="QR Access" text="Share only what you choose, for a short time." />
        <Tile to="/health-card" icon={CreditCard} title="Health Card" text="Your Health ID and QR." />
        <Tile to="/profile" icon={UserRound} title="Health Profile" text="Allergies, conditions, medicines." />
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-[#123047]">Recent records</h2><Link to="/vault" className="text-xs font-semibold text-[#087F8C] hover:underline">View all</Link></div>
        {docs.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No records yet. <Link to="/vault" className="font-semibold text-[#087F8C] hover:underline">Upload your first record</Link></p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {docs.map((d) => (
              <li key={d.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-medium text-[#123047] truncate">{d.title}</p><p className="text-xs text-slate-500">{CAT(d.category)}</p></div>
                <span className="text-xs text-slate-500 shrink-0">{fmtDate(d.document_date)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="flex items-start gap-2 text-xs text-slate-500"><ShieldCheck className="w-4 h-4 shrink-0 text-[#087F8C]" /> Your documents are encrypted. Only you decide who sees what, and every access is logged.</p>
    </div>
  );
};
