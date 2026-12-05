import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore, type AuthUser } from '../store/useAuthStore';
import { BrandLogo } from '../components/BrandLogo';
import { DURATION_OPTIONS, fmtExpiry, catLabel } from '../components/AccessRequestForm';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#123047] focus:outline-none focus:ring-2 focus:ring-[#087F8C]/40 focus:border-[#087F8C]';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

interface Req { id: string; status: string; created_at: string; decided_at: string | null; hospital_name: string; hospital_city: string; org_type?: string; purpose_label: string; purpose_note: string; categories: string[]; granted_categories: string[] | null; requested_days: number; expires_at: string | null; end_reason: string | null }

const Chip: React.FC<{ tone: 'amber' | 'teal' | 'slate' | 'red'; children: React.ReactNode }> = ({ tone, children }) => {
  const c = { amber: 'bg-amber-50 text-amber-800 border-amber-200', teal: 'bg-[#E6F9F6] text-[#04685A] border-teal-200', slate: 'bg-slate-100 text-slate-600 border-slate-200', red: 'bg-red-50 text-red-700 border-red-200' }[tone];
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${c}`}>{children}</span>;
};

const ReviewCard: React.FC<{ r: Req; onDecide: (id: string, body: Record<string, unknown>) => void }> = ({ r, onDecide }) => {
  const [cats, setCats] = useState<string[]>(r.categories);
  const [days, setDays] = useState(r.requested_days);
  const opts = DURATION_OPTIONS.filter(([d]) => d <= r.requested_days);
  const insurer = r.org_type === 'insurer';
  return (
    <li className="rounded-xl border border-amber-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="text-base font-semibold text-[#123047]">{r.hospital_name}</p><p className="text-xs text-slate-500">{insurer ? 'Insurer' : 'Hospital'} · {r.hospital_city} · asked on {r.created_at.slice(0, 10)}</p></div>
        <Chip tone="amber">Waiting for you</Chip>
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-xs font-semibold text-slate-500">Why they ask</dt><dd className="text-[#123047]">{r.purpose_label}{r.purpose_note ? ` · "${r.purpose_note}"` : ''}</dd></div>
        <div><dt className="text-xs font-semibold text-slate-500">They asked for</dt><dd className="text-[#123047]">{r.requested_days} day{r.requested_days > 1 ? 's' : ''}</dd></div>
      </dl>
      <fieldset><legend className="text-xs font-semibold text-slate-500">Records you share (untick to hold some back)</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{r.categories.map((c) => (
          <label key={c} className="flex items-center gap-1.5 text-sm text-slate-700"><input type="checkbox" checked={cats.includes(c)} onChange={() => setCats(cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c])} />{catLabel(c)}</label>
        ))}</div></fieldset>
      <div><label className="text-xs font-semibold text-slate-500" htmlFor={`d-${r.id}`}>Access lasts</label>
        <select id={`d-${r.id}`} className="ml-2 rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm" value={days} onChange={(e) => setDays(Number(e.target.value))}>{opts.map(([d, l]) => <option key={d} value={d}>{l}</option>)}</select></div>
      <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">{insurer ? 'An insurer sees the list of documents only (title, type, date), never the files. ' : 'The hospital can see the list of the records you tick. '}Access ends by itself when the time is up. You can take it back at any time, and this is saved in your Access history.</p>
      <div className="flex gap-2">
        <button disabled={cats.length === 0} onClick={() => onDecide(r.id, { decision: 'approved', days, categories: cats })} className="rounded-lg bg-[#087F8C] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Approve access</button>
        <button onClick={() => onDecide(r.id, { decision: 'denied' })} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#123047]">Decline</button>
      </div>
    </li>
  );
};

export const ApprovalsPage: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [rows, setRows] = useState<Req[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => apiFetch<{ requests: Req[] }>('/api/me/access-requests').then((r) => setRows(r.requests)).catch((x) => setErr(x.message));
  useEffect(() => { document.title = 'Approvals | SWASTHYA'; load(); }, []);
  const decide = async (id: string, body: Record<string, unknown>) => {
    try { await apiFetch(`/api/me/access-requests/${id}/decide`, { method: 'POST', body: JSON.stringify(body) }); pushToast('success', body.decision === 'approved' ? 'Access given.' : body.decision === 'denied' ? 'Request declined.' : 'Access removed.'); load(); }
    catch (x) { pushToast('error', x instanceof Error ? x.message : 'Could not save.'); }
  };
  const by = (s: string) => (rows ?? []).filter((r) => r.status === s);
  const past = [...by('denied'), ...by('revoked')];
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#123047]">Approvals</h1>
        <p className="text-sm text-slate-600">A hospital sees only the reports it added itself. Insurers see nothing. To see more, they must ask you, say why, and you decide here. Every decision is saved in <Link to="/access-history" className="font-semibold text-[#087F8C] underline">Access history</Link>.</p>
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {!rows ? <Loader2 className="w-5 h-5 animate-spin text-slate-400" /> : (
        <>
          <section><h2 className="mb-2 text-sm font-semibold text-[#123047]">Waiting for you ({by('pending').length})</h2>
            <ul className="space-y-3">{by('pending').map((r) => <ReviewCard key={r.id} r={r} onDecide={decide} />)}</ul>
            {by('pending').length === 0 && <p className="text-sm text-slate-500">No requests right now.</p>}
          </section>
          <section><h2 className="mb-2 text-sm font-semibold text-[#123047]">Have access now ({by('approved').length})</h2>
            <ul className="space-y-2">{by('approved').map((r) => (
              <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-sm font-semibold text-[#123047]">{r.hospital_name}</p>
                    <p className="text-xs text-slate-500">{r.org_type === 'insurer' ? 'Insurer · document list only' : 'Hospital'} · {r.purpose_label}</p>
                    <p className="mt-1 text-xs text-slate-600">Sharing: {(r.granted_categories ?? r.categories).map(catLabel).join(', ')}</p>
                    <p className="text-xs text-slate-600">Ends {fmtExpiry(r.expires_at)}</p></div>
                  <div className="flex items-center gap-2"><Chip tone="teal">Active</Chip>
                    <button onClick={() => decide(r.id, { decision: 'revoked' })} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-[#123047]">Stop sharing</button></div>
                </div>
              </li>))}</ul>
            {by('approved').length === 0 && <p className="text-sm text-slate-500">None.</p>}
          </section>
          {past.length > 0 && (
            <section><h2 className="mb-2 text-sm font-semibold text-[#123047]">Past</h2>
              <ul className="space-y-2">{[...past].sort((a, b) => (a.decided_at ?? '') < (b.decided_at ?? '') ? 1 : -1).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
                  <div><p className="text-sm font-medium text-[#123047]">{r.hospital_name}</p><p className="text-xs text-slate-500">{r.purpose_label} · {(r.decided_at ?? r.created_at).slice(0, 10)}</p></div>
                  {r.status === 'denied' ? <Chip tone="slate">Declined</Chip> : r.end_reason === 'expired' ? <Chip tone="slate">Ended, time ran out</Chip> : <Chip tone="slate">You stopped it</Chip>}
                </li>))}</ul></section>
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
