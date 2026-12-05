import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CreditCard, FileText, History, Loader2, QrCode, ShieldCheck, UserRound } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { fmtDate, type Profile } from '../lib/profile';

interface Doc { id: string; title: string; category: string; document_date: string }
const CAT = (c: string) => ({ lab_report: 'Lab report', prescription: 'Prescription', discharge_summary: 'Discharge summary', radiology_dicom: 'Radiology', consultation_note: 'Consultation note' } as Record<string, string>)[c] ?? c.replace(/_/g, ' ');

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
  const [pending, setPending] = useState<Array<{ id: string; hospital_name: string; purpose_label: string }>>([]);
  const [recent, setRecent] = useState<Array<{ ts: string; title: string }>>([]);

  useEffect(() => {
    Promise.all([apiFetch<Profile>('/api/me/profile'), apiFetch<{ documents: Doc[] }>('/api/sharing/documents')])
      .then(([prof, d]) => { setP(prof); setDocs(d.documents.slice(0, 5)); })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load your dashboard.'));
    apiFetch<{ requests: Array<{ id: string; status: string; hospital_name: string; purpose_label: string }> }>('/api/me/access-requests').then((r) => setPending(r.requests.filter((x) => x.status === 'pending'))).catch(() => {});
    apiFetch<{ items: Array<{ ts: string; title: string }> }>('/api/me/access-history').then((r) => setRecent(r.items.slice(0, 3))).catch(() => {});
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

      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-gradient-to-r from-[#123047] to-[#087F8C] p-5 text-white">
        <div className="flex-1 min-w-[200px]"><p className="text-base font-semibold">Need to show a record?</p><p className="text-sm text-teal-50/90">Pick what to share and for how long. You can stop any time.</p></div>
        <Link to="/sharing" className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[#123047] hover:bg-teal-50"><QrCode className="w-4 h-4" /> Share records</Link>
      </div>

      {pending.length > 0 && (
        <Link to="/approvals" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 hover:bg-amber-100">
          <Bell className="w-4 h-4 mt-0.5 shrink-0" />
          <span><b>{pending.length} request{pending.length > 1 ? 's' : ''} waiting for you.</b> {pending[0].hospital_name} asks for access ({pending[0].purpose_label}).{pending.length > 1 ? ` And ${pending.length - 1} more.` : ''} Review and decide.</span>
        </Link>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-xs text-slate-500">Records stored</p><p className="mt-1 text-2xl font-bold text-[#123047]">{p.document_count}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-xs text-slate-500">Active QR sessions</p><p className="mt-1 text-2xl font-bold text-[#123047]">{p.active_sharing_sessions}</p>
          <p className="text-xs text-slate-500 mt-1">{p.active_sharing_sessions === 0 ? 'Nobody can see your information right now.' : 'Someone with the link can open what you chose to share.'}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-xs text-slate-500">Blood group</p><p className="mt-1 text-2xl font-bold text-[#123047]">{p.blood_group}</p></div>
      </div>

      {(p.document_count === 0 || missing.length > 0) && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-[#123047]">Getting started</h2>
          <ol className="mt-3 space-y-2 text-sm">
            {([[p.emergency_contact_name && p.emergency_contact_phone ? true : false, 'Add an emergency contact', '/profile'], [p.document_count > 0, 'Upload your first record', '/vault?upload=1'], [p.active_sharing_sessions > 0, 'Try sharing with a QR link', '/sharing']] as Array<[boolean, string, string]>).map(([done, label, to]) => (
              <li key={label} className="flex items-center gap-2"><span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-[#087F8C] text-white' : 'border border-slate-300 text-slate-400'}`}>{done ? '✓' : ''}</span>{done ? <span className="text-slate-500 line-through">{label}</span> : <Link to={to} className="font-medium text-[#123047] hover:text-[#087F8C] hover:underline">{label}</Link>}</li>
            ))}
          </ol>
        </section>
      )}

      {missing.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Your profile is missing {missing.join(' and ')}. <Link to="/profile" className="font-semibold underline">Update your profile</Link>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Tile to="/vault" icon={FileText} title="My Records" text="Upload and view your documents." />
        <Tile to="/sharing" icon={QrCode} title="Share records" text="Share only what you choose, for a short time." />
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

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-base font-semibold text-[#123047]"><History className="w-4 h-4 text-[#087F8C]" /> Privacy activity</h2><Link to="/access-history" className="text-xs font-semibold text-[#087F8C] hover:underline">See all</Link></div>
        {recent.length === 0 ? <p className="mt-3 text-sm text-slate-500">Nothing yet. When anyone asks for or opens your information, it shows up here.</p> : (
          <ul className="mt-3 divide-y divide-slate-100">{recent.map((r, i) => <li key={i} className="py-2 text-sm text-[#123047]">{r.title}<span className="block text-xs text-slate-400">{new Date(r.ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></li>)}</ul>
        )}
      </section>

      <p className="flex items-start gap-2 text-xs text-slate-500"><ShieldCheck className="w-4 h-4 shrink-0 text-[#087F8C]" /> Your documents are encrypted. Only you decide who sees what, and every access is logged.</p>
    </div>
  );
};
