import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BarChart3, CalendarDays, FileUp, Loader2, ScanLine, Search, UserPlus, Users, FileText, ClipboardList, Clock, Camera } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { BarChart, ListBars, Panel, StatCard, monthLabel, CATNAME } from '../components/ui';
import { HospitalPortal } from './HospitalPages';
import { HospitalArt } from '../components/HospitalArt';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#123047] focus:outline-none focus:ring-2 focus:ring-[#087F8C]/40 focus:border-[#087F8C]';
const btnCls = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#087F8C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#06636D] disabled:opacity-60';
const dt = (s?: string | null) => s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'None yet';
const ACCESS: Record<string, string> = { none: 'No request', pending: 'Waiting', approved: 'Allowed', denied: 'Declined', revoked: 'Taken back', expired: 'Ended' };

interface Me { hospital: { name: string; city: string }; staff_name: string; is_admin?: boolean; total_uploads: number; usage?: { patients_with_uploads: number; requests_sent: number; waiting: number; access_active: number } }
interface Pt { full_name: string; health_id: string; uploads: number; last_upload: string | null; access: string }
interface Ap { id: string; requested_date: string; requested_time: string; status: string; full_name: string; health_id: string }

const PatientTable: React.FC<{ rows: Pt[]; limit?: number }> = ({ rows, limit }) => {
  const list = limit ? rows.slice(0, limit) : rows;
  if (list.length === 0) return <div className="flex flex-col items-center gap-2 rounded-lg bg-slate-50 p-6 text-center"><Users className="h-8 w-8 text-[#7CCBD3]" /><p className="text-sm text-slate-600">No patients yet. Create a profile or upload a report for a Health ID and they appear here.</p></div>;
  return (
    <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead><tr className="border-b border-slate-200 text-xs text-slate-500"><th className="py-2 pr-3 font-semibold">Patient</th><th className="py-2 pr-3 font-semibold">Health ID</th><th className="py-2 pr-3 font-semibold">Reports</th><th className="hidden py-2 pr-3 font-semibold sm:table-cell">Last upload</th><th className="py-2 font-semibold">Access</th></tr></thead>
      <tbody>{list.map((r) => (
        <tr key={r.health_id} className="border-b border-slate-100">
          <td className="py-2.5 pr-3 font-medium text-[#123047]">{r.full_name}</td>
          <td className="py-2.5 pr-3"><Link className="whitespace-nowrap font-mono text-xs text-[#087F8C] hover:underline" to={`/hospital/patients?id=${r.health_id}`}>{r.health_id}</Link></td>
          <td className="py-2.5 pr-3 text-slate-600">{r.uploads}</td><td className="hidden py-2.5 pr-3 text-slate-600 sm:table-cell">{dt(r.last_upload)}</td>
          <td className="py-2.5"><span className="rounded-full bg-[#E6F9F6] px-2.5 py-0.5 text-xs font-semibold text-[#06636D]">{ACCESS[r.access] ?? r.access}</span></td>
        </tr>))}</tbody></table></div>
  );
};

export const HospitalDashboard: React.FC = () => {
  const [me, setMe] = useState<Me | null>(null);
  const [pts, setPts] = useState<Pt[] | null>(null);
  const [aps, setAps] = useState<Ap[]>([]);
  const nav = useNavigate();
  const [hid, setHid] = useState('');
  useEffect(() => {
    document.title = 'Hospital dashboard | SWASTHYA';
    apiFetch<Me>('/api/hospital/me').then(setMe).catch(() => {});
    apiFetch<{ patients: Pt[] }>('/api/hospital/patients').then((r) => setPts(r.patients)).catch(() => setPts([]));
    apiFetch<{ appointments: Ap[] }>('/api/appointments/hospital').then((r) => setAps(r.appointments)).catch(() => {});
  }, []);
  const waiting = aps.filter((a) => a.status === 'requested');
  const upcoming = aps.filter((a) => a.status === 'confirmed' && a.requested_date >= new Date().toISOString().slice(0, 10)).sort((a, b) => (a.requested_date + a.requested_time).localeCompare(b.requested_date + b.requested_time));
  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div><h1 className="text-xl sm:text-2xl font-bold text-[#123047]">{me?.hospital.name ?? 'Hospital dashboard'}</h1><p className="text-sm text-slate-600">{me ? `${me.hospital.city} · signed in as ${me.staff_name}` : 'Loading'}</p></div>
        <HospitalArt className="hidden h-20 w-32 sm:block" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Users} label="Patients" value={pts ? pts.length : '...'} hint="Worked with this hospital" to="/hospital/patients" />
        <StatCard icon={FileText} label="Reports uploaded" value={me ? me.total_uploads : '...'} to="/hospital/upload" tone="green" />
        <StatCard icon={ClipboardList} label="Access requests" value={me?.usage ? `${me.usage.waiting} waiting` : '...'} hint={me?.usage ? `${me.usage.access_active} active now` : undefined} tone="amber" />
        <StatCard icon={CalendarDays} label="Appointment requests" value={waiting.length} hint="Waiting for you" to="/hospital/appointments" tone="slate" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Recent patients" icon={Users} action={{ to: '/hospital/patients', label: 'View all' }} className="lg:col-span-2">{pts === null ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" /> : <PatientTable rows={pts} limit={6} />}</Panel>
        <div className="space-y-6">
          <Panel title="Quick access">
            <form onSubmit={(e) => { e.preventDefault(); if (hid.trim()) nav(`/hospital/patients?id=${encodeURIComponent(hid.trim().toUpperCase())}`); }} className="flex gap-2">
              <input aria-label="Health ID" className={inputCls} placeholder="Health ID, like SW-XXXX" value={hid} onChange={(e) => setHid(e.target.value)} />
              <button className={btnCls} aria-label="Find patient"><Search className="h-4 w-4" /></button>
            </form>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[['/hospital/scan', ScanLine, 'Scan QR'], ['/hospital/upload', FileUp, 'Upload'], ['/hospital/patients', UserPlus, 'New patient']].map(([to, Icon, label]) => { const I = Icon as typeof Users; return <Link key={String(label)} to={String(to)} className="flex flex-col items-center gap-1 rounded-xl bg-[#E6F9F6] p-3 text-center text-xs font-semibold text-[#123047] hover:bg-[#D5F0F2]"><I className="h-5 w-5 text-[#087F8C]" />{String(label)}</Link>; })}
            </div>
          </Panel>
          <Panel title="Upcoming appointments" icon={Clock} action={{ to: '/hospital/appointments', label: 'Manage' }}>
            {upcoming.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">No confirmed appointments ahead.</p> : <ul className="divide-y divide-slate-100">{upcoming.slice(0, 4).map((a) => <li key={a.id} className="py-2 text-sm"><span className="font-medium text-[#123047]">{a.full_name}</span><span className="block text-xs text-slate-500">{dt(a.requested_date + 'T00:00:00')}, {a.requested_time}</span></li>)}</ul>}
          </Panel>
        </div>
      </div>
    </div>
  );
};

export const HospitalPatients: React.FC = () => {
  const [pts, setPts] = useState<Pt[] | null>(null);
  useEffect(() => { apiFetch<{ patients: Pt[] }>('/api/hospital/patients').then((r) => setPts(r.patients)).catch(() => setPts([])); }, []);
  return (
    <div className="max-w-5xl space-y-6">
      <Panel title="Patients" icon={Users}>{pts === null ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" /> : <PatientTable rows={pts} />}</Panel>
      <HospitalPortal heading="Find or add a patient" showStats={false} />
    </div>
  );
};
export const HospitalUpload: React.FC = () => <HospitalPortal heading="Upload Reports" showStats={false} uploadOnly />;

interface ScanPatient {
  health_id: string; full_name: string; access: string; profile_status: string;
  my_uploads: Array<{ id: string; title: string; category: string; document_date: string }>;
}

export const HospitalScan: React.FC = () => {
  const nav = useNavigate();
  const [link, setLink] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [cam, setCam] = useState(false);
  const [found, setFound] = useState<ScanPatient | null>(null);
  const [busy, setBusy] = useState(false);
  const scanner = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const open = useCallback((raw: string) => {
    const text = raw.trim();
    // The Health ID printed on a patient's registration PDF is the QR on that document, so a scan
    // of it looks the patient up at the desk instead of opening a sharing link.
    if (/^SW-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(text)) {
      setErr(null); setFound(null); setBusy(true);
      apiFetch<ScanPatient>(`/api/hospital/patient/${encodeURIComponent(text.toUpperCase())}`)
        .then(setFound)
        .catch((e) => setErr(e instanceof Error ? e.message : 'No SWASTHYA profile found for this Health ID.'))
        .finally(() => setBusy(false));
      return;
    }
    const m = text.match(/\/health-access\/([A-Za-z0-9_-]{20,})/) ?? (/^[A-Za-z0-9_-]{40,}$/.test(text) ? [null, text] : null);
    if (!m) { setErr('This is not a SWASTHYA QR link or Health ID.'); return; }
    nav(`/health-access/${m[1]}`);
  }, [nav]);
  const stop = useCallback(async () => { try { await scanner.current?.stop(); scanner.current?.clear(); } catch { /* ignore */ } scanner.current = null; setCam(false); }, []);
  useEffect(() => () => { void stop(); }, [stop]);
  const start = async () => {
    setErr(null); setCam(true);
    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      await new Promise((r) => setTimeout(r, 50));
      const s = new Html5Qrcode('qr-reader'); scanner.current = s as unknown as typeof scanner.current;
      await s.start({ facingMode: 'environment' }, { fps: 8, qrbox: 240 }, (text) => { void stop(); open(text); }, () => {});
    } catch { setCam(false); setErr('Camera is not available. Paste the QR link below instead.'); }
  };
  return (
    <div className="max-w-2xl space-y-6">
      <div><h1 className="text-xl sm:text-2xl font-bold text-[#123047]">Scan QR</h1><p className="text-sm text-slate-600">Scan the patient's SWASTHYA QR to see only what they chose to share, until it ends.</p></div>
      <Panel title="Scan with camera" icon={Camera}>
        {cam ? <div id="qr-reader" className="overflow-hidden rounded-xl" /> : (
          <div className="flex flex-col items-center gap-3 rounded-xl bg-[#E6F9F6] p-8 text-center"><ScanLine className="h-12 w-12 text-[#087F8C]" /><button onClick={start} className={btnCls}>Start camera</button></div>
        )}
        {cam && <button onClick={() => void stop()} className="mt-3 text-sm font-semibold text-slate-600 hover:underline">Stop camera</button>}
      </Panel>
      <Panel title="Or paste the QR link">
        <form onSubmit={(e) => { e.preventDefault(); setErr(null); open(link); }} className="flex gap-2">
          <input aria-label="QR link" className={inputCls} placeholder="https://.../health-access/..." value={link} onChange={(e) => setLink(e.target.value)} required />
          <button className={btnCls}>Open</button>
        </form>
        {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        {busy && <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Looking up the Health ID</p>}
        {found && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-semibold text-[#123047]">{found.full_name} <span className="ml-1 font-mono text-xs text-slate-500">{found.health_id}</span></p>
            <p className="mt-1 text-xs text-slate-500">Access: {ACCESS[found.access] ?? found.access} · Profile: {found.profile_status} · {found.my_uploads.length} report(s) uploaded by this hospital</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to={`/hospital/upload?id=${found.health_id}`} className={btnCls}>Upload a report</Link>
              <Link to={`/hospital/patients?id=${found.health_id}`} className="inline-flex items-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700">Open patient</Link>
            </div>
            <p className="mt-3 text-[11px] text-slate-500">Only what this hospital uploaded is visible here. Anything more needs the patient to approve a request.</p>
          </div>
        )}
      </Panel>
    </div>
  );
};

export const HospitalAnalytics: React.FC = () => {
  const [d, setD] = useState<{ uploads_by_month: Array<{ m: string; c: number }>; uploads_by_category: Array<{ category: string; c: number }>; requests_by_status: Array<{ status: string; c: number }>; appointments_by_status: Array<{ status: string; c: number }> } | null>(null);
  useEffect(() => { document.title = 'Analytics | SWASTHYA'; apiFetch<NonNullable<typeof d>>('/api/hospital/analytics').then(setD).catch(() => {}); }, []);
  if (!d) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading</div>;
  const st = (r: Array<{ status: string; c: number }>) => r.map((x) => ({ label: x.status.charAt(0).toUpperCase() + x.status.slice(1), value: x.c }));
  return (
    <div className="max-w-6xl space-y-6">
      <div><h1 className="text-xl sm:text-2xl font-bold text-[#123047]">Analytics</h1><p className="text-sm text-slate-600">Counts from this hospital's own activity in SWASTHYA.</p></div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Reports uploaded by month" icon={BarChart3}><BarChart data={d.uploads_by_month.map((x) => ({ label: monthLabel(x.m), value: x.c }))} empty="Upload a report to see this chart." /></Panel>
        <Panel title="Reports by type"><ListBars data={d.uploads_by_category.map((x) => ({ label: CATNAME[x.category] ?? x.category, value: x.c }))} empty="No reports uploaded yet." /></Panel>
        <Panel title="Access requests"><ListBars data={st(d.requests_by_status)} empty="No access requests yet." /></Panel>
        <Panel title="Appointment requests"><ListBars data={st(d.appointments_by_status)} empty="No appointment requests yet." /></Panel>
      </div>
    </div>
  );
};

interface Staff { id: string; full_name: string; email: string; status: string; role: string; you: boolean }
export const HospitalStaff: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [d, setD] = useState<{ is_admin: boolean; staff: Staff[] } | null>(null);
  const [f, setF] = useState({ full_name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => apiFetch<NonNullable<typeof d>>('/api/hospital/staff').then(setD).catch(() => {}), []);
  useEffect(() => { document.title = 'Staff | SWASTHYA'; load(); }, [load]);
  const add = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(null); try { await apiFetch('/api/hospital/staff', { method: 'POST', body: JSON.stringify(f) }); pushToast('success', 'Staff account created. Share the password with them in person.'); setF({ full_name: '', email: '', password: '' }); await load(); } catch (x) { setErr(x instanceof Error ? x.message : 'Could not add staff.'); } finally { setBusy(false); } };
  const toggle = async (s: Staff) => { try { await apiFetch(`/api/hospital/staff/${s.id}/status`, { method: 'POST', body: JSON.stringify({ active: s.status !== 'active' }) }); await load(); } catch (x) { pushToast('error', x instanceof Error ? x.message : 'Could not update.'); } };
  return (
    <div className="max-w-5xl space-y-6">
      <div><h1 className="text-xl sm:text-2xl font-bold text-[#123047]">Staff Management</h1><p className="text-sm text-slate-600">People who can sign in for this hospital.</p></div>
      <Panel title="Staff" icon={Users}>
        {!d ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" /> : <ul className="divide-y divide-slate-100">{d.staff.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E6F9F6] text-sm font-bold text-[#087F8C]">{s.full_name.charAt(0).toUpperCase()}</span><div><p className="text-sm font-semibold text-[#123047]">{s.full_name}{s.you ? ' (you)' : ''}</p><p className="text-xs text-slate-500">{s.email} · {s.role === 'admin' ? 'Admin' : 'Desk staff'}</p></div></div>
            <div className="flex items-center gap-3"><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{s.status === 'active' ? 'Active' : 'Disabled'}</span>
              {d.is_admin && !s.you && <button onClick={() => toggle(s)} className="text-xs font-semibold text-[#087F8C] hover:underline">{s.status === 'active' ? 'Disable' : 'Enable'}</button>}</div>
          </li>))}</ul>}
      </Panel>
      {d?.is_admin ? (
        <Panel title="Add a staff member" icon={UserPlus}>
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-3">
            <input aria-label="Full name" className={inputCls} placeholder="Full name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} required minLength={2} />
            <input aria-label="Work email" type="email" className={inputCls} placeholder="Work email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
            <input aria-label="Temporary password" type="password" autoComplete="new-password" className={inputCls} placeholder="Password, 10+ characters" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={10} />
            <div className="sm:col-span-3"><button className={btnCls} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Create account</button></div>
          </form>
          {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        </Panel>
      ) : d && <p className="text-sm text-slate-500">Only the hospital admin can add or disable staff.</p>}
    </div>
  );
};
