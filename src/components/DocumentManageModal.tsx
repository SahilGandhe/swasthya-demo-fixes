import React, { useEffect, useState } from 'react';
import { X, Link2, History, Trash2, Copy, Ban } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';

interface Share { id: string; label: string; expires_at: string; max_views: number; view_count: number; revoked_at: string | null; last_viewed_at: string | null; passcode_required: number }
interface LogEvent { actor_name: string; actor_role: string; facility_name: string; action: string; purpose: string; created_at: string }

const fmt = (iso: string) => new Date(iso).toLocaleString();
const actionLabel = (a: string) => a.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** Share links, access history and delete for one document. */
export const DocumentManageModal: React.FC<{ docId: string; title: string; onClose: () => void; onDeleted: () => void }> = ({ docId, title, onClose, onDeleted }) => {
  const { pushToast } = useAuthStore();
  const [tab, setTab] = useState<'share' | 'history'>('share');
  const [shares, setShares] = useState<Share[]>([]);
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [hours, setHours] = useState(24);
  const [views, setViews] = useState(5);
  const [passcode, setPasscode] = useState('');
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = async () => {
    try {
      setShares((await apiFetch<{ shares: Share[] }>(`/api/records/${docId}/shares`)).shares);
      setEvents((await apiFetch<{ events: LogEvent[] }>(`/api/records/${docId}/access-log`)).events);
    } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not load.'); }
  };
  useEffect(() => { load(); }, [docId]);

  const create = async () => {
    try {
      const r = await apiFetch<{ link_path: string }>(`/api/records/${docId}/shares`, { method: 'POST', body: JSON.stringify({ expires_in_hours: hours, max_views: views, passcode: passcode || undefined, label }) });
      setFresh(window.location.origin + r.link_path);
      setPasscode(''); setLabel('');
      await load();
    } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not create link.'); }
  };
  const revoke = async (id: string) => {
    try { await apiFetch(`/api/records/${docId}/shares/${id}`, { method: 'DELETE' }); pushToast('success', 'Link revoked. It stops working immediately.'); await load(); }
    catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not revoke.'); }
  };
  const del = async () => {
    try { await apiFetch(`/api/records/${docId}`, { method: 'DELETE' }); pushToast('success', 'Document deleted.'); onDeleted(); }
    catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not delete.'); }
  };

  const state = (s: Share) => s.revoked_at ? 'Revoked' : new Date(s.expires_at) < new Date() ? 'Expired' : s.view_count >= s.max_views ? 'Used up' : 'Active';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Manage document">
      <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[88vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">{title}</h2>
            <p className="text-xs text-slate-500 mt-0.5">Share, review who opened it, or delete.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex gap-1 px-5 pt-3">
          {([['share', 'Share links', Link2], ['history', 'Access history', History]] as const).map(([id, text, Icon]) => (
            <button key={id} onClick={() => setTab(id)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border ${tab === id ? 'bg-teal-50 border-teal-300 text-teal-900' : 'border-slate-200 text-slate-600'}`}>
              <Icon className="w-3.5 h-3.5" />{text}
            </button>
          ))}
        </div>
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {tab === 'share' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1"><span className="text-slate-600">Valid for</span>
                  <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="w-full px-2 py-2 border border-slate-200 rounded-lg bg-white">
                    <option value={1}>1 hour</option><option value={24}>24 hours</option><option value={72}>3 days</option><option value={168}>7 days</option>
                  </select></label>
                <label className="space-y-1"><span className="text-slate-600">Maximum opens</span>
                  <select value={views} onChange={(e) => setViews(Number(e.target.value))} className="w-full px-2 py-2 border border-slate-200 rounded-lg bg-white">
                    {[1, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select></label>
                <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Who is it for? (optional)" maxLength={80} className="px-3 py-2 border border-slate-200 rounded-lg" />
                <input value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="Passcode (optional, 4+ chars)" className="px-3 py-2 border border-slate-200 rounded-lg" />
              </div>
              <button onClick={create} className="px-4 py-2 bg-teal-700 text-white rounded-lg font-semibold hover:bg-teal-800">Create share link</button>
              {fresh && (
                <div className="border border-amber-300 bg-amber-50 rounded-lg p-3 space-y-2">
                  <p className="text-amber-900 font-medium">Copy this link now. It is shown only once.</p>
                  <div className="flex gap-2">
                    <input readOnly value={fresh} onFocus={(e) => e.currentTarget.select()} className="flex-1 px-2 py-1.5 border border-amber-200 rounded bg-white font-mono text-[11px]" />
                    <button onClick={() => { navigator.clipboard?.writeText(fresh); pushToast('success', 'Link copied.'); }} className="px-2.5 border border-amber-300 rounded bg-white inline-flex items-center gap-1"><Copy className="w-3.5 h-3.5" />Copy</button>
                  </div>
                  <p className="text-amber-900/80">Anyone with this link can open this one document until it expires, runs out of opens, or you revoke it.</p>
                </div>
              )}
              <div className="space-y-2">
                {shares.length === 0 && <p className="text-slate-500">No share links yet.</p>}
                {shares.map((s) => (
                  <div key={s.id} className="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">{s.label || 'Share link'} <span className="text-slate-500 font-normal">· {state(s)}</span></p>
                      <p className="text-slate-500">Opened {s.view_count} of {s.max_views} · expires {fmt(s.expires_at)}{s.passcode_required ? ' · passcode' : ''}</p>
                    </div>
                    {state(s) === 'Active' && <button onClick={() => revoke(s.id)} className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 border border-rose-200 text-rose-700 rounded hover:bg-rose-50"><Ban className="w-3.5 h-3.5" />Revoke</button>}
                  </div>
                ))}
              </div>
            </>
          )}
          {tab === 'history' && (
            <div className="space-y-2">
              {events.length === 0 && <p className="text-slate-500">Nobody has opened this document yet.</p>}
              {events.map((e, i) => (
                <div key={i} className="border border-slate-200 rounded-lg p-3">
                  <p className="font-medium text-slate-800">{actionLabel(e.action)} <span className="text-slate-500 font-normal">· {fmt(e.created_at)}</span></p>
                  <p className="text-slate-500">{e.actor_name} ({e.actor_role.replace('_', ' ')}){e.facility_name ? ` · ${e.facility_name}` : ''}{e.purpose ? ` · ${e.purpose}` : ''}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-3">
          {!confirmDelete ? (
            <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 text-xs text-rose-700 hover:underline"><Trash2 className="w-3.5 h-3.5" />Delete document</button>
          ) : (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-700">Hide it now and destroy its key after the grace period?</span>
              <button onClick={del} className="px-2.5 py-1 bg-rose-700 text-white rounded">Delete</button>
              <button onClick={() => setConfirmDelete(false)} className="px-2.5 py-1 border border-slate-200 rounded">Keep</button>
            </div>
          )}
          <button onClick={onClose} className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs">Close</button>
        </div>
      </div>
    </div>
  );
};
