import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, FilePlus2, Loader2, QrCode, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { fmtExpiry, catLabel } from '../components/AccessRequestForm';

interface Item { ts: string; kind: 'organisation' | 'qr' | 'upload'; title: string; detail: string; result: 'ok' | 'blocked' | 'info' }
interface Data { items: Item[]; active: { organisations: Array<{ id: string; org: string; purpose: string; expires_at: string | null; categories: string[] }>; qr_links: Array<{ id: string; label: string; expires_at: string }> } }
const FILTERS: Array<['all' | Item['kind'], string]> = [['all', 'Everything'], ['organisation', 'Hospitals and insurers'], ['qr', 'QR links'], ['upload', 'Reports added']];
const ICON = { organisation: Building2, qr: QrCode, upload: FilePlus2 };

export const AccessHistoryPage: React.FC = () => {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState<'all' | Item['kind']>('all');
  useEffect(() => { document.title = 'Access history | SWASTHYA'; apiFetch<Data>('/api/me/access-history').then(setD).catch((e) => setErr(e.message)); }, []);
  const items = useMemo(() => (d?.items ?? []).filter((i) => f === 'all' || i.kind === f), [d, f]);
  if (err) return <p role="alert" className="text-sm text-red-700">{err}</p>;
  if (!d) return <Loader2 className="w-5 h-5 animate-spin text-slate-400" />;
  const nothingActive = d.active.organisations.length === 0 && d.active.qr_links.length === 0;
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#102447]">Access history</h1>
        <p className="text-sm text-slate-600">Who can see your records right now, and everything that happened before. Only you can see this page.</p>
      </div>
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[#102447]"><ShieldCheck className="w-4 h-4 text-[#1769E8]" /> Active now</h2>
        {nothingActive ? <p className="mt-2 text-sm text-slate-600">Nobody can see your information right now.</p> : (
          <ul className="mt-3 space-y-2 text-sm">
            {d.active.organisations.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2"><span><b className="text-[#102447]">{o.org}</b> · {o.categories.map(catLabel).join(', ')} · ends {fmtExpiry(o.expires_at)}</span><Link to="/approvals" className="text-xs font-semibold text-[#1769E8] underline">Stop sharing</Link></li>
            ))}
            {d.active.qr_links.map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-2"><span><b className="text-[#102447]">QR link "{q.label}"</b> · ends {fmtExpiry(q.expires_at)}</span><Link to="/sharing" className="text-xs font-semibold text-[#1769E8] underline">Stop sharing</Link></li>
            ))}
          </ul>
        )}
      </section>
      <div role="tablist" aria-label="Filter history" className="flex flex-wrap gap-2">
        {FILTERS.map(([k, l]) => <button key={k} role="tab" aria-selected={f === k} onClick={() => setF(k)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${f === k ? 'bg-[#1769E8] text-white' : 'border border-slate-300 bg-white text-[#102447]'}`}>{l}</button>)}
      </div>
      {items.length === 0 ? <p className="text-sm text-slate-500">Nothing here yet.</p> : (
        <ol className="space-y-2">
          {items.map((i, n) => { const Icon = ICON[i.kind]; return (
            <li key={`${i.ts}-${n}`} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-3">
              <span className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${i.result === 'blocked' ? 'bg-red-50 text-red-600' : 'bg-[#E8F0FD] text-[#1769E8]'}`}><Icon className="w-4 h-4" /></span>
              <div className="min-w-0"><p className="text-sm font-medium text-[#102447]">{i.title}</p>{i.detail && <p className="text-xs text-slate-600">{i.detail}</p>}<p className="text-xs text-slate-400">{fmtExpiry(i.ts)}</p></div>
            </li>); })}
        </ol>
      )}
      <p className="text-sm text-slate-600">Something here looks wrong? <Link to="/support" className="font-semibold text-[#1769E8] underline">Report it to support</Link>.</p>
    </div>
  );
};
