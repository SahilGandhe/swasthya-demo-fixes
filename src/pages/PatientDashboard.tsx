import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CalendarDays, CreditCard, Droplets, FileText, FlaskConical, History, Loader2, Pill, QrCode, ShieldCheck, UserRound, Upload } from 'lucide-react';
import { BarChart, ListBars, Panel, StatCard, monthLabel } from '../components/ui';
import { apiFetch } from '../lib/api';
import { fmtDate, type Profile } from '../lib/profile';

interface Doc { id: string; title: string; category: string; document_date: string }
const CAT = (c: string) => ({ lab_report: 'Lab report', prescription: 'Prescription', discharge_summary: 'Discharge summary', radiology_dicom: 'Radiology', consultation_note: 'Consultation note' } as Record<string, string>)[c] ?? c.replace(/_/g, ' ');

const Tile: React.FC<{ to: string; icon: React.ComponentType<{ className?: string }>; title: string; text: string }> = ({ to, icon: Icon, title, text }) => (
  <Link to={to} className="group rounded-xl border border-slate-200 bg-white p-5 hover:border-[#1769E8] hover:shadow-sm transition">
    <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#E8F0FD] text-[#1769E8]"><Icon className="w-5 h-5" /></span>
    <p className="mt-3 text-sm font-semibold text-[#102447]">{title}</p>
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
      .then(([prof, d]) => { setP(prof); setDocs(d.documents); })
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
  const byType = docs.reduce<Record<string, number>>((m, d) => { m[d.category] = (m[d.category] || 0) + 1; return m; }, {});
  const mm = docs.reduce<Record<string, number>>((m, d) => { const k = d.document_date.slice(0, 7); m[k] = (m[k] || 0) + 1; return m; }, {});
  const byMonth = Object.keys(mm).sort().slice(-6).map((k) => ({ label: monthLabel(k), value: mm[k] }));

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#102447]">Welcome back, {first}</h1>
        <p className="mt-2 inline-flex items-center gap-2 rounded-full border border-[#C9DBFA] bg-white px-3 py-1 text-xs text-slate-600">Health ID <span className="font-mono font-semibold text-[#1257C4]">{p.health_id}</span></p>
      </div>

      {pending.length > 0 && (
        <Link to="/approvals" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 hover:bg-amber-100">
          <Bell className="w-4 h-4 mt-0.5 shrink-0" />
          <span><b>{pending.length} request{pending.length > 1 ? 's' : ''} waiting for you.</b> {pending[0].hospital_name} asks for access ({pending[0].purpose_label}).{pending.length > 1 ? ` And ${pending.length - 1} more.` : ''} Review and decide.</span>
        </Link>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={FileText} label="Records stored" value={p.document_count} to="/vault" />
        <StatCard icon={QrCode} label="Active QR sessions" value={p.active_sharing_sessions} to="/sharing" tone="green" />
        <StatCard icon={Bell} label="Requests waiting" value={pending.length} to="/approvals" tone="amber" />
        <StatCard icon={Droplets} label="Blood group" value={p.blood_group || 'Not set'} to="/profile" tone="slate" />
      </div>
      <p className="-mt-3 text-xs text-slate-500">{p.active_sharing_sessions === 0 ? 'Nobody can see your information through a QR link right now.' : 'Someone with an active link can open what you chose to share.'}</p>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Health overview" icon={FileText} className="lg:col-span-2">
          <p className="mb-3 text-xs text-slate-500">Records you have stored, by month of the record date.</p>
          <BarChart data={byMonth} empty="Upload a record to see your overview." />
          <div className="mt-5 border-t border-slate-100 pt-4"><p className="mb-3 text-xs font-semibold text-slate-600">By type</p><ListBars data={Object.entries(byType).map(([c, n]) => ({ label: CAT(c), value: n }))} empty="No records yet." /></div>
        </Panel>
        <div className="space-y-6">
          <Panel title="Quick actions">
            <div className="grid grid-cols-2 gap-2">
              {([['/vault?upload=1', Upload, 'Upload record'], ['/appointments', CalendarDays, 'Appointment'], ['/prescriptions', Pill, 'Prescriptions'], ['/lab-reports', FlaskConical, 'Lab reports']] as Array<[string, React.ComponentType<{ className?: string }>, string]>).map(([to, I, l]) => (
                <Link key={l} to={to} className="flex flex-col items-center gap-1.5 rounded-xl bg-[#E8F0FD] p-3 text-center text-xs font-semibold text-[#102447] hover:bg-[#d9e7fc]"><I className="h-5 w-5 text-[#1769E8]" />{l}</Link>
              ))}
            </div>
          </Panel>
          <div className="rounded-xl bg-gradient-to-br from-[#1769E8] to-[#1257C4] p-5 text-white">
            <ShieldCheck className="h-8 w-8 text-blue-100" />
            <p className="mt-3 text-base font-semibold">Your Health ID, always with you</p>
            <p className="mt-1 text-sm text-blue-50/90">Create a QR for your emergency details. It ends on its own date.</p>
            <Link to="/health-card" className="mt-4 inline-flex rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#102447] hover:bg-blue-50">Open Health ID</Link>
          </div>
        </div>
      </div>

      {(p.document_count === 0 || missing.length > 0) && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-[#102447]">Getting started</h2>
          <ol className="mt-3 space-y-2 text-sm">
            {([[p.emergency_contact_name && p.emergency_contact_phone ? true : false, 'Add an emergency contact', '/profile'], [p.document_count > 0, 'Upload your first record', '/vault?upload=1'], [p.active_sharing_sessions > 0, 'Try sharing with a QR link', '/sharing']] as Array<[boolean, string, string]>).map(([done, label, to]) => (
              <li key={label} className="flex items-center gap-2"><span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-[#1769E8] text-white' : 'border border-slate-300 text-slate-400'}`}>{done ? '✓' : ''}</span>{done ? <span className="text-slate-500 line-through">{label}</span> : <Link to={to} className="font-medium text-[#102447] hover:text-[#1769E8] hover:underline">{label}</Link>}</li>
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
        <Tile to="/health-card" icon={CreditCard} title="Health ID" text="Your Health ID and QR." />
        <Tile to="/profile" icon={UserRound} title="Health Profile" text="Allergies, conditions, medicines." />
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-[#102447]">Recent records</h2><Link to="/vault" className="text-xs font-semibold text-[#1769E8] hover:underline">View all</Link></div>
        {docs.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No records yet. <Link to="/vault" className="font-semibold text-[#1769E8] hover:underline">Upload your first record</Link></p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {docs.slice(0, 5).map((d) => (
              <li key={d.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-medium text-[#102447] truncate">{d.title}</p><p className="text-xs text-slate-500">{CAT(d.category)}</p></div>
                <span className="text-xs text-slate-500 shrink-0">{fmtDate(d.document_date)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-base font-semibold text-[#102447]"><History className="w-4 h-4 text-[#1769E8]" /> Privacy activity</h2><Link to="/access-history" className="text-xs font-semibold text-[#1769E8] hover:underline">See all</Link></div>
        {recent.length === 0 ? <p className="mt-3 text-sm text-slate-500">Nothing yet. When anyone asks for or opens your information, it shows up here.</p> : (
          <ul className="mt-3 divide-y divide-slate-100">{recent.map((r, i) => <li key={i} className="py-2 text-sm text-[#102447]">{r.title}<span className="block text-xs text-slate-400">{new Date(r.ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></li>)}</ul>
        )}
      </section>

      <p className="flex items-start gap-2 text-xs text-slate-500"><ShieldCheck className="w-4 h-4 shrink-0 text-[#1769E8]" /> Your documents are encrypted. Only you decide who sees what, and every access is logged.</p>
    </div>
  );
};
