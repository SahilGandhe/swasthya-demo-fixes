import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { BrandLogo } from '../components/BrandLogo';
import { AccessRequestForm, fmtExpiry, catLabel, type RequestDetails } from '../components/AccessRequestForm';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#123047] focus:outline-none focus:ring-2 focus:ring-[#087F8C]/40 focus:border-[#087F8C]';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';
const btnCls = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#087F8C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#066b76] disabled:opacity-60';

export const InsurerRegisterPage: React.FC = () => {
  const nav = useNavigate();
  const { pushToast } = useAuthStore();
  const [f, setF] = useState({ insurer_name: '', city: '', staff_name: '', email: '', password: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Insurer registration | SWASTHYA'; }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await apiFetch('/api/insurer/register', { method: 'POST', body: JSON.stringify(f) }); pushToast('success', 'Registered. Sign in to continue.'); nav('/login'); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Could not register.'); } finally { setBusy(false); }
  };
  return (
    <div className="min-h-screen bg-[#EFF8FA]">
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center"><Link to="/"><BrandLogo variant="default" size="md" /></Link></header>
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="text-2xl font-bold text-[#123047]">Register your insurance company</h1>
        <p className="mt-1 text-sm text-slate-600">You can ask a patient for access to their document list using their Health ID. You see nothing until the patient approves your request, and they can take it back at any time.</p>
        <form onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div><label htmlFor="i-n" className={labelCls}>Company name</label><input id="i-n" className={inputCls} value={f.insurer_name} onChange={(e) => setF({ ...f, insurer_name: e.target.value })} required minLength={3} /></div>
          <div><label htmlFor="i-c" className={labelCls}>City</label><input id="i-c" className={inputCls} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} required /></div>
          <div><label htmlFor="i-s" className={labelCls}>Your name</label><input id="i-s" className={inputCls} value={f.staff_name} onChange={(e) => setF({ ...f, staff_name: e.target.value })} required /></div>
          <div><label htmlFor="i-e" className={labelCls}>Work email</label><input id="i-e" type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></div>
          <div><label htmlFor="i-p" className={labelCls}>Password (10+ characters)</label><input id="i-p" type="password" className={inputCls} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={10} /></div>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <button className={`${btnCls} w-full`} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Register</button>
        </form>
      </main>
    </div>
  );
};

interface Doc { id: string; title: string; category: string; document_date: string; facility_name?: string }
interface Lookup { health_id: string; full_name: string; profile_status: string; access: string; documents: Doc[]; grant?: { purpose: string; categories: string[]; expires_at: string | null } | null }
interface Me { insurer: { name: string; city: string }; staff_name: string; requests: Array<{ id: string; status: string; created_at: string; full_name: string; health_id: string }> }

export const InsurerPortal: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [me, setMe] = useState<Me | null>(null);
  const [hid, setHid] = useState('');
  const [p, setP] = useState<Lookup | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loadMe = () => apiFetch<Me>('/api/insurer/me').then(setMe).catch(() => {});
  useEffect(() => { document.title = 'Insurer desk | SWASTHYA'; loadMe(); }, []);
  const look = async (id = hid) => {
    setBusy(true); setErr(null); setP(null);
    try { setP(await apiFetch<Lookup>(`/api/insurer/patient/${encodeURIComponent(id.trim().toUpperCase())}`)); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Lookup failed.'); } finally { setBusy(false); }
  };
  const ask = async (d: RequestDetails) => {
    if (!p) return; setBusy(true); setErr(null);
    try { await apiFetch('/api/insurer/access-requests', { method: 'POST', body: JSON.stringify({ health_id: p.health_id, ...d }) }); pushToast('success', 'Request sent. The patient approves it from their login.'); await look(p.health_id); loadMe(); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Could not send the request.'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold text-[#123047]">{me ? me.insurer.name : 'Insurer desk'}</h1>
        <p className="text-sm text-slate-600">{me ? `${me.insurer.city} · signed in as ${me.staff_name}` : ''}</p>
      </div>
      {err && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      <form onSubmit={(e) => { e.preventDefault(); look(); }} className="flex gap-2">
        <input aria-label="Health ID" className={inputCls} placeholder="Health ID, like SW-XXXX-XXXX" value={hid} onChange={(e) => setHid(e.target.value)} required />
        <button className={btnCls} disabled={busy}>Find</button>
      </form>
      {p && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div><p className="text-lg font-semibold text-[#123047]">{p.full_name}</p><p className="text-sm text-slate-600">{p.health_id}</p></div>
          {p.access === 'approved' ? (
            <div><p className="mb-1 text-sm font-semibold text-[#123047]">Documents the patient allowed you to see</p>
              {p.grant && <p className="mb-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">Allowed by the patient: {p.grant.categories.map(catLabel).join(', ')}. Ends {fmtExpiry(p.grant.expires_at)}.</p>}
              {p.documents.length === 0 ? <p className="text-sm text-slate-500">No documents yet.</p> : (
                <ul className="divide-y divide-slate-100">{p.documents.map((d) => (<li key={d.id} className="py-2 text-sm"><span className="font-medium text-[#123047]">{d.title}</span> <span className="text-slate-500">· {d.category.replace('_', ' ')} · {d.document_date}{d.facility_name ? ` · ${d.facility_name}` : ''}</span></li>))}</ul>
              )}
              <p className="mt-2 text-xs text-slate-500">This is a list only. File contents are not shown to insurers.</p>
            </div>
          ) : p.access === 'pending' ? <p className="text-sm text-amber-700">Waiting for the patient to approve.</p> : p.profile_status !== 'approved' ? <p className="text-sm text-slate-600">This profile is waiting for review, so access cannot be requested yet.</p> : (
            <div className="space-y-2"><p className="text-sm text-slate-600">You cannot see any records until the patient approves.</p><AccessRequestForm busy={busy} insurer onSubmit={ask} /></div>
          )}
        </div>
      )}
      {me && me.requests.length > 0 && (
        <div><p className="mb-1 text-sm font-semibold text-[#123047]">Your requests</p>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4">{me.requests.map((r) => (<li key={r.id} className="py-2 text-sm"><span className="font-medium text-[#123047]">{r.full_name}</span> <span className="text-slate-500">· {r.health_id} · {r.status}</span></li>))}</ul></div>
      )}
    </div>
  );
};
