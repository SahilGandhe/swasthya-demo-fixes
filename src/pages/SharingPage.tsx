import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Download, Loader2, Printer, Lock, QrCode, ShieldCheck, ShieldOff, X } from 'lucide-react';
import { apiFetch } from '../lib/api';

type Scope = 'identity' | 'emergency_contact' | 'blood_group' | 'allergies' | 'conditions' | 'medications' | 'documents';
interface Session {
  id: string; label: string; purpose: string; scopes: Scope[]; document_count: number; pin_protected: boolean;
  status: 'active' | 'expired' | 'revoked'; expires_at: string; revoked_at: string | null; created_at: string;
  access_count: number; last_accessed_at: string | null;
}
interface HistoryEvent { id: string; event_type: string; status: string; accessed_at: string; session_label: string | null }
interface Doc { id: string; title: string; category: string; document_date: string }
interface Created { id: string; label: string; url: string; qr_data_url: string; expires_at: string; pin_protected: boolean; scopes: Scope[] }

const SCOPE_INFO: Record<Scope, { label: string; hint: string; sensitive?: boolean }> = {
  identity: { label: 'Basic identity', hint: 'Health ID, date of birth, gender. Your name is always shown so the viewer knows who this is.' },
  emergency_contact: { label: 'Emergency contact', hint: 'Name and phone of your emergency contact.' },
  blood_group: { label: 'Blood group', hint: 'Your blood group.' },
  allergies: { label: 'Allergies', hint: 'Allergies you have recorded.', sensitive: true },
  conditions: { label: 'Existing conditions', hint: 'Conditions you have recorded.', sensitive: true },
  medications: { label: 'Current medications', hint: 'Active medications on your record.', sensitive: true },
  documents: { label: 'Selected documents', hint: 'Only the documents you tick below.', sensitive: true },
};
const EXPIRY: Array<{ label: string; minutes: number }> = [
  { label: '15 minutes', minutes: 15 }, { label: '1 hour', minutes: 60 }, { label: '24 hours', minutes: 1440 },
  { label: '7 days', minutes: 10080 }, { label: '30 days', minutes: 43200 },
];
const EVENT_LABEL: Record<string, string> = {
  viewed: 'Opened', document_viewed: 'Opened a document', open_denied: 'Blocked attempt', document_denied: 'Blocked document request', revoked_by_patient: 'You revoked this link',
};
const STATUS_LABEL: Record<string, string> = {
  granted: 'Allowed', ok: 'Done', revoked: 'Link was revoked', expired: 'Link had expired', invalid: 'Link not valid', pin_required: 'PIN not given', pin_wrong: 'Wrong PIN', not_in_scope: 'Not shared',
};
const fmt = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const SharingPage: React.FC = () => {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [history, setHistory] = useState<HistoryEvent[] | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [tab, setTab] = useState<'sessions' | 'history'>('sessions');
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, h, d] = await Promise.all([
        apiFetch<{ sessions: Session[] }>('/api/sharing'),
        apiFetch<{ events: HistoryEvent[] }>('/api/sharing/history'),
        apiFetch<{ documents: Doc[] }>('/api/sharing/documents'),
      ]);
      setSessions(s.sessions); setHistory(h.events); setDocs(d.documents); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load your sharing sessions.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const revoke = async (id: string) => {
    if (!window.confirm('Revoke this link now? Anyone using it will lose access immediately.')) return;
    try { await apiFetch(`/api/sharing/${id}/revoke`, { method: 'POST' }); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not revoke.'); }
  };
  const revokeAll = async () => {
    if (!window.confirm('Revoke every active link? This cannot be undone, but you can make new ones.')) return;
    try { await apiFetch('/api/sharing/revoke-all', { method: 'POST' }); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not revoke.'); }
  };
  const active = sessions?.filter((s) => s.status === 'active') ?? [];

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#123047]">Share records</h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Create a QR link that shows only what you choose, for a time you choose. You can switch it off at any moment, and you can see every time it was used.
          </p>
        </div>
        <div className="flex gap-2">
          {active.length > 0 && (
            <button onClick={revokeAll} className="inline-flex items-center gap-2 px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-slate-700 hover:border-rose-400 hover:text-rose-700">
              <ShieldOff className="w-4 h-4" aria-hidden /> Revoke all
            </button>
          )}
          <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-2 px-4 py-2 bg-[#087F8C] text-white rounded-lg text-sm font-semibold hover:bg-[#06636D]">
            <QrCode className="w-4 h-4" aria-hidden /> New sharing session
          </button>
        </div>
      </div>

      {error && <div role="alert" className="border border-rose-200 bg-rose-50 text-rose-800 text-sm rounded-lg p-3">{error}</div>}

      <div role="tablist" className="flex gap-1 border-b border-slate-200">
        {(['sessions', 'history'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-semibold -mb-px border-b-2 ${tab === t ? 'border-[#087F8C] text-[#123047]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {t === 'sessions' ? `Sharing sessions${sessions ? ` (${sessions.length})` : ''}` : 'Access history'}
          </button>
        ))}
      </div>

      {sessions === null && !error && <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p>}

      {tab === 'sessions' && sessions && (sessions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-[#087F8C] mx-auto" aria-hidden />
          <p className="font-semibold text-[#123047]">Nothing is being shared</p>
          <p className="text-sm text-slate-600">Nobody can see your information until you create a sharing session.</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {sessions.map((s) => (
            <li key={s.id} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-[#123047]">{s.label}</p>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${s.status === 'active' ? 'bg-emerald-50 text-emerald-800' : s.status === 'expired' ? 'bg-slate-100 text-slate-600' : 'bg-rose-50 text-rose-800'}`}>
                    {s.status === 'active' ? 'Active' : s.status === 'expired' ? 'Expired' : 'Revoked'}
                  </span>
                  {s.pin_protected && <span className="inline-flex items-center gap-1 text-[11px] text-slate-600"><Lock className="w-3 h-3" aria-hidden /> PIN</span>}
                </div>
                {s.purpose && <p className="text-xs text-slate-600">{s.purpose}</p>}
                <p className="text-xs text-slate-600">Shares: {s.scopes.map((x) => SCOPE_INFO[x].label + (x === 'documents' ? ` (${s.document_count})` : '')).join(', ')}</p>
                <p className="text-xs text-slate-500">
                  Created {fmt(s.created_at)} · {s.status === 'revoked' && s.revoked_at ? `revoked ${fmt(s.revoked_at)}` : `${s.status === 'expired' ? 'expired' : 'expires'} ${fmt(s.expires_at)}`}
                  {' · '}opened {s.access_count} time{s.access_count === 1 ? '' : 's'}{s.last_accessed_at ? `, last ${fmt(s.last_accessed_at)}` : ''}
                </p>
              </div>
              {s.status === 'active' && (
                <button onClick={() => revoke(s.id)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:border-rose-400 hover:text-rose-700">Revoke</button>
              )}
            </li>
          ))}
        </ul>
      ))}

      {tab === 'history' && history && (history.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">No one has opened a link yet.</div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <ul className="sm:hidden divide-y divide-slate-100">
            {history.map((e) => (
              <li key={e.id} className="p-3 text-sm space-y-0.5">
                <p className="font-medium text-slate-900">{e.session_label || 'Unknown link'}</p>
                <p className="text-slate-700">{EVENT_LABEL[e.event_type] || e.event_type} · {STATUS_LABEL[e.status] || e.status}</p>
                <p className="text-xs text-slate-500 tabular-nums">{fmt(e.accessed_at)}</p>
              </li>
            ))}
          </ul>
          <table className="hidden sm:table w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-200"><th scope="col" className="p-3 font-medium">When</th><th scope="col" className="p-3 font-medium">Session</th><th scope="col" className="p-3 font-medium">What happened</th><th scope="col" className="p-3 font-medium">Result</th></tr></thead>
            <tbody>
              {history.map((e) => (
                <tr key={e.id} className="border-b border-slate-100 last:border-0">
                  <td className="p-3 whitespace-nowrap tabular-nums">{fmt(e.accessed_at)}</td>
                  <td className="p-3">{e.session_label || 'Unknown link'}</td>
                  <td className="p-3">{EVENT_LABEL[e.event_type] || e.event_type}</td>
                  <td className="p-3">{STATUS_LABEL[e.status] || e.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-3 text-[11px] text-slate-500 border-t border-slate-100">Viewers do not sign in, so we can only record the time and result of each attempt, not who they are.</p>
        </div>
      ))}

      {showForm && <CreateDialog docs={docs} onClose={() => setShowForm(false)} onCreated={(c) => { setShowForm(false); setCreated(c); load(); setTab('sessions'); }} />}
      {created && <CreatedDialog c={created} onClose={() => setCreated(null)} />}
    </div>
  );
};

const CreateDialog: React.FC<{ docs: Doc[]; onClose: () => void; onCreated: (c: Created) => void }> = ({ docs, onClose, onCreated }) => {
  const [label, setLabel] = useState('');
  const [purpose, setPurpose] = useState('');
  const [scopes, setScopes] = useState<Set<Scope>>(new Set(['identity', 'emergency_contact', 'blood_group']));
  const [docIds, setDocIds] = useState<Set<string>>(new Set());
  const [minutes, setMinutes] = useState(60);
  const [pin, setPin] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toggle = <T,>(set: Set<T>, v: T, fn: (s: Set<T>) => void) => { const n = new Set(set); n.has(v) ? n.delete(v) : n.add(v); fn(n); };
  const sensitive = useMemo(() => [...scopes].some((s) => SCOPE_INFO[s].sensitive), [scopes]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!label.trim()) return setErr('Give this link a name, for example "Dr. Rao clinic visit".');
    if (scopes.size === 0) return setErr('Choose at least one thing to share.');
    if (scopes.has('documents') && docIds.size === 0) return setErr('Tick the documents to share, or untick "Selected documents".');
    if (pin && !/^\d{4,8}$/.test(pin)) return setErr('PIN must be 4 to 8 digits.');
    if (!consent) return setErr('Please confirm that you agree to share this information.');
    setBusy(true);
    try {
      const c = await apiFetch<Created>('/api/sharing', {
        method: 'POST',
        body: JSON.stringify({ label: label.trim(), purpose: purpose.trim(), scopes: [...scopes], document_ids: scopes.has('documents') ? [...docIds] : [], expires_in_minutes: minutes, pin: pin || undefined, consent: true }),
      });
      onCreated(c);
    } catch (e2) { setErr(e2 instanceof Error ? e2.message : 'Could not create the link.'); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#123047]/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="new-share-title">
      <form onSubmit={submit} className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-xl p-5 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="new-share-title" className="text-lg font-bold text-[#123047]">New sharing session</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-slate-500 hover:text-slate-800"><X className="w-5 h-5" /></button>
        </div>
        <div className="space-y-3">
          <label className="block text-sm font-medium text-[#123047]">Name this link
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Dr. Rao clinic visit" className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </label>
          <label className="block text-sm font-medium text-[#123047]">Reason (optional)
            <input value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={200} placeholder="Emergency visit" className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </label>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-[#123047]">What can the viewer see?</legend>
          {(Object.keys(SCOPE_INFO) as Scope[]).map((s) => (
            <label key={s} className="flex items-start gap-3 p-2 rounded-lg hover:bg-slate-50 cursor-pointer">
              <input type="checkbox" checked={scopes.has(s)} onChange={() => toggle(scopes, s, setScopes)} className="mt-1" />
              <span><span className="block text-sm font-semibold text-[#123047]">{SCOPE_INFO[s].label}</span><span className="block text-xs text-slate-600">{SCOPE_INFO[s].hint}</span></span>
            </label>
          ))}
        </fieldset>
        {scopes.has('documents') && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-[#123047]">Documents to share</legend>
            {docs.length === 0 ? <p className="text-xs text-slate-600">You have no documents yet. Upload one in My Records first.</p> : (
              <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                {docs.map((d) => (
                  <label key={d.id} className="flex items-center gap-3 p-2 text-sm cursor-pointer hover:bg-slate-50">
                    <input type="checkbox" checked={docIds.has(d.id)} onChange={() => toggle(docIds, d.id, setDocIds)} />
                    <span className="min-w-0 truncate">{d.title}<span className="text-xs text-slate-500"> · {d.document_date}</span></span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        )}
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block text-sm font-medium text-[#123047]">Link works for
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              {EXPIRY.map((o) => <option key={o.minutes} value={o.minutes}>{o.label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-[#123047]">PIN {sensitive ? '(recommended)' : '(optional)'}
            <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="off" placeholder="4 to 8 digits" className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </label>
        </div>
        {pin === '' && sensitive && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">This link shares sensitive details. A PIN means a stranger who photographs the QR still cannot read them. Tell the viewer the PIN separately.</p>}
        <label className="flex items-start gap-3 text-sm text-slate-700">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
          <span>I agree to share the information above with anyone who opens this link until it expires or I revoke it. This information is entered by me and is not verified.</span>
        </label>
        {err && <div role="alert" className="border border-rose-200 bg-rose-50 text-rose-800 text-sm rounded-lg p-3">{err}</div>}
        <div className="flex justify-end gap-2 sticky bottom-0 bg-white border-t border-slate-100 -mx-5 -mb-5 px-5 py-3">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button>
          <button disabled={busy} className="px-4 py-2 bg-[#087F8C] text-white rounded-lg text-sm font-semibold hover:bg-[#06636D] disabled:opacity-60 inline-flex items-center gap-2">
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Create QR link
          </button>
        </div>
      </form>
    </div>
  );
};

const CreatedDialog: React.FC<{ c: Created; onClose: () => void }> = ({ c, onClose }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(c.url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt('Copy this link', c.url); }
  };
  return (
    <div className="fixed inset-0 z-50 bg-[#123047]/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="created-title">
      <div className="bg-white w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-xl p-5 space-y-4 text-center">
        <h2 id="created-title" className="text-lg font-bold text-[#123047]">{c.label}</h2>
        <img src={c.qr_data_url} alt="QR code for this sharing link" className="w-64 h-64 mx-auto border border-slate-200 rounded-lg" />
        <p className="text-xs text-slate-600">Valid until {fmt(c.expires_at)}{c.pin_protected ? ' · PIN required' : ''}</p>
        <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2 text-left">This QR and link are shown only once. We keep only a scrambled version, so we cannot show them again. If you lose it, revoke it and make a new one.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button onClick={copy} className="inline-flex items-center gap-2 px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-[#123047]"><Copy className="w-4 h-4" aria-hidden /> {copied ? 'Copied' : 'Copy link'}</button>
          <a href={c.qr_data_url} download={`swasthya-qr-${c.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`} className="inline-flex items-center gap-2 px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-[#123047]"><Download className="w-4 h-4" aria-hidden /> Download QR</a>
          <button onClick={() => window.print()} className="inline-flex items-center gap-2 px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-[#123047]"><Printer className="w-4 h-4" aria-hidden /> Print</button>
        </div>
        <button onClick={onClose} className="w-full px-4 py-2 bg-[#123047] text-white rounded-lg text-sm font-semibold">Done</button>
      </div>
    </div>
  );
};
