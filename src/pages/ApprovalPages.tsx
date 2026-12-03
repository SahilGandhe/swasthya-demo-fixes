import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore, type AuthUser } from '../store/useAuthStore';
import { BrandLogo } from '../components/BrandLogo';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#123047] focus:outline-none focus:ring-2 focus:ring-[#087F8C]/40 focus:border-[#087F8C]';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface Req { id: string; status: string; created_at: string; decided_at: string | null; hospital_name: string; hospital_city: string; org_type?: string }

export const ApprovalsPage: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [rows, setRows] = useState<Req[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => apiFetch<{ requests: Req[] }>('/api/me/access-requests').then((r) => setRows(r.requests)).catch((x) => setErr(x.message));
  useEffect(() => { document.title = 'Approvals | SWASTHYA'; load(); }, []);
  const decide = async (id: string, decision: string) => {
    try { await apiFetch(`/api/me/access-requests/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision }) }); pushToast('success', decision === 'approved' ? 'Access given.' : decision === 'denied' ? 'Request declined.' : 'Access removed.'); load(); }
    catch (x) { pushToast('error', x instanceof Error ? x.message : 'Could not save.'); }
  };
  const by = (s: string) => (rows ?? []).filter((r) => r.status === s);
  const card = (r: Req, actions: React.ReactNode) => (
    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <div><p className="text-sm font-semibold text-[#123047]">{r.hospital_name}</p><p className="text-xs text-slate-500">{r.org_type === 'insurer' ? 'Insurer · sees your document list only' : 'Hospital'} · {r.hospital_city} · asked on {r.created_at.slice(0, 10)}</p></div>
      <div className="flex gap-2">{actions}</div>
    </li>
  );
  const btn = (label: string, onClick: () => void, primary = false) => (
    <button onClick={onClick} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${primary ? 'bg-[#087F8C] text-white' : 'border border-slate-300 bg-white text-[#123047]'}`}>{label}</button>
  );
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#123047]">Approvals</h1>
        <p className="text-sm text-slate-600">A hospital sees only the reports it added itself. Insurers see nothing. To see more, they must ask you and you must approve here. You can take access back at any time.</p>
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {!rows ? <Loader2 className="w-5 h-5 animate-spin text-slate-400" /> : (
        <>
          <section><h2 className="mb-2 text-sm font-semibold text-[#123047]">Waiting for you ({by('pending').length})</h2>
            <ul className="space-y-2">{by('pending').map((r) => card(r, <>{btn('Approve', () => decide(r.id, 'approved'), true)}{btn('Decline', () => decide(r.id, 'denied'))}</>))}</ul>
            {by('pending').length === 0 && <p className="text-sm text-slate-500">No requests right now.</p>}
          </section>
          <section><h2 className="mb-2 text-sm font-semibold text-[#123047]">Hospitals and insurers with access ({by('approved').length})</h2>
            <ul className="space-y-2">{by('approved').map((r) => card(r, btn('Take back access', () => decide(r.id, 'revoked'))))}</ul>
            {by('approved').length === 0 && <p className="text-sm text-slate-500">None.</p>}
          </section>
          {(by('denied').length + by('revoked').length) > 0 && (
            <section><h2 className="mb-2 text-sm font-semibold text-[#123047]">Past</h2>
              <ul className="space-y-2">{[...by('denied'), ...by('revoked')].map((r) => card(r, <span className="text-xs text-slate-500">{r.status}</span>))}</ul></section>
          )}
        </>
      )}
    </div>
  );
};

export const ClaimPage: React.FC = () => {
  const nav = useNavigate();
  const { setAuth, pushToast } = useAuthStore();
  const [f, setF] = useState({ health_id: '', date_of_birth: '', email: '', password: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Claim your profile | SWASTHYA'; }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/claim', { method: 'POST', body: JSON.stringify({ ...f, health_id: f.health_id.trim().toUpperCase() }) });
      setAuth(r.token, r.user); pushToast('success', 'Profile claimed.'); nav('/patient');
    } catch (x) { setErr(x instanceof Error ? x.message : 'Could not claim.'); } finally { setBusy(false); }
  };
  return (
    <div className="min-h-screen bg-[#EFF8FA]">
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center"><Link to="/"><BrandLogo variant="default" size="md" /></Link></header>
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="text-2xl font-bold text-[#123047]">Claim your profile</h1>
        <p className="mt-1 text-sm text-slate-600">A hospital made a SWASTHYA profile for you. Enter the Health ID they gave you and your date of birth, then set your own email and password.</p>
        <form onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div><label htmlFor="c-h" className={labelCls}>Health ID</label><input id="c-h" className={inputCls} value={f.health_id} onChange={(e) => setF({ ...f, health_id: e.target.value })} required /></div>
          <div><label htmlFor="c-d" className={labelCls}>Date of birth</label><input id="c-d" type="date" className={inputCls} value={f.date_of_birth} onChange={(e) => setF({ ...f, date_of_birth: e.target.value })} required /></div>
          <div><label htmlFor="c-e" className={labelCls}>Your email</label><input id="c-e" type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></div>
          <div><label htmlFor="c-p" className={labelCls}>New password (8+ characters)</label><input id="c-p" type="password" className={inputCls} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={8} /></div>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <button className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#087F8C] py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Claim profile</button>
        </form>
      </main>
    </div>
  );
};
