import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { fmtDate } from '../lib/profile';

interface Req { id: string; category: string; subject: string; status: string; created_at: string }
const CAT: Record<string, string> = { help: 'Help', bug: 'Problem', privacy: 'Privacy', account_deletion: 'Account deletion' };
const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#087F8C]/40 focus:border-[#087F8C]';

export const SupportPage: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [list, setList] = useState<Req[] | null>(null);
  const [f, setF] = useState({ category: 'help', subject: '', description: '' });
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setList((await apiFetch<{ requests: Req[] }>('/api/me/support')).requests); } catch { setList([]); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await apiFetch('/api/me/support', { method: 'POST', body: JSON.stringify(f) });
      setF({ category: 'help', subject: '', description: '' }); pushToast('success', 'Request sent.'); await load();
    } catch (err) { pushToast('error', err instanceof Error ? err.message : 'Could not send.'); }
    finally { setBusy(false); }
  };
  const requestDeletion = async () => {
    if (!window.confirm('Ask for your account and records to be deleted? An administrator will review the request.')) return;
    try { await apiFetch('/api/me/delete-request', { method: 'POST' }); pushToast('success', 'Deletion request sent.'); await load(); }
    catch (err) { pushToast('error', err instanceof Error ? err.message : 'Could not send.'); }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#123047]">Help and support</h1>
        <p className="text-sm text-slate-600 mt-1">Administrators can read your request but never your medical records.</p>
      </div>
      <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="grid sm:grid-cols-[1fr_2fr] gap-3">
          <div><label htmlFor="s-cat" className="block text-xs font-semibold text-slate-600 mb-1">Topic</label>
            <select id="s-cat" className={inputCls} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              <option value="help">Help</option><option value="bug">Problem</option><option value="privacy">Privacy</option>
            </select></div>
          <div><label htmlFor="s-sub" className="block text-xs font-semibold text-slate-600 mb-1">Subject</label>
            <input id="s-sub" className={inputCls} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} maxLength={150} required minLength={3} /></div>
        </div>
        <div><label htmlFor="s-desc" className="block text-xs font-semibold text-slate-600 mb-1">Details</label>
          <textarea id="s-desc" rows={4} className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={3000} required minLength={5} /></div>
        <p className="text-xs text-slate-500">Do not write medical details here.</p>
        <button disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-[#087F8C] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{busy && <Loader2 className="w-4 h-4 animate-spin" />} Send request</button>
      </form>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-[#123047]">Your requests</h2>
        {list === null ? <p className="mt-3 text-sm text-slate-500">Loading</p> : list.length === 0 ? <p className="mt-3 text-sm text-slate-500">You have not sent any requests.</p> : (
          <ul className="mt-3 divide-y divide-slate-100">
            {list.map((r) => (
              <li key={r.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0"><p className="text-sm font-medium text-[#123047] truncate">{r.subject}</p><p className="text-xs text-slate-500">{CAT[r.category] ?? r.category} · {fmtDate(r.created_at)}</p></div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs capitalize text-slate-700">{r.status.replace('_', ' ')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-red-200 bg-white p-5">
        <h2 className="text-base font-semibold text-red-800">Delete my account</h2>
        <p className="text-sm text-slate-600 mt-1">Sends a request to an administrator. Your records are removed when it is approved.</p>
        <button onClick={requestDeletion} className="mt-3 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">Request deletion</button>
      </section>
    </div>
  );
};
