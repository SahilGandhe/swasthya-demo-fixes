import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Mail, RefreshCw, Send, Eye, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';

type LogRow = {
  id: string; to_email: string; account_type: string; template: string; category: string; subject: string;
  status: string; attempts: number; provider: string | null; provider_message_id: string | null;
  last_error: string | null; created_at: string; sent_at: string | null;
};
type Summary = {
  total: number;
  provider_note?: string;
  by_status: Array<{ k: string; n: number }>;
  by_account_type: Array<{ k: string; n: number }>;
  by_template: Array<{ k: string; n: number }>;
  provider: string;
  recent: LogRow[];
};
type TemplateRow = { key: string; label: string; subject: string; enabled: boolean };

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-');
const STATUS_TONE: Record<string, string> = {
  sent: 'bg-emerald-50 text-emerald-800',
  delivered: 'bg-emerald-50 text-emerald-800',
  queued: 'bg-amber-50 text-amber-800',
  sending: 'bg-amber-50 text-amber-800',
  failed: 'bg-red-50 text-red-800',
  skipped: 'bg-slate-100 text-slate-700',
};
const TYPE_LABEL: Record<string, string> = { patient: 'Patient', hospital: 'Hospital', insurer: 'Organization', provider: 'Provider', system: 'Account' };

/** The administrator's view of the registration email system: what went out, what failed, and the switches. */
export const EmailAutomationPanel: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [status, setStatus] = useState('');
  const [accountType, setAccountType] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ key: string; subject: string; html: string } | null>(null);
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (accountType) params.set('account_type', accountType);
      if (q.trim()) params.set('q', q.trim());
      const [s, l, t] = await Promise.all([
        apiFetch<Summary>('/api/admin/email/summary'),
        apiFetch<{ logs: LogRow[] }>(`/api/admin/email/logs?${params.toString()}`),
        apiFetch<{ templates: TemplateRow[] }>('/api/admin/email/templates'),
      ]);
      setSummary(s);
      setLogs(l.logs);
      setTemplates(t.templates);
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Could not load the email panel.');
    } finally {
      setBusy(false);
    }
  }, [status, accountType, q, pushToast]);

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const countOf = (list: Array<{ k: string; n: number }> | undefined, key: string) => list?.find((r) => r.k === key)?.n ?? 0;

  const retry = async (row: LogRow) => {
    try {
      await apiFetch(`/api/admin/email/logs/${row.id}/retry`, { method: 'POST' });
      pushToast('success', 'Queued for another attempt.');
      load();
    } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Retry failed.'); }
  };

  const resend = async (row: LogRow) => {
    try {
      await apiFetch(`/api/admin/email/logs/${row.id}/resend`, { method: 'POST' });
      pushToast('success', 'Sending the same message again.');
      load();
    } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Resend failed.'); }
  };

  const toggle = async (row: TemplateRow) => {
    try {
      await apiFetch(`/api/admin/email/templates/${row.key}/toggle`, { method: 'POST', body: JSON.stringify({ enabled: !row.enabled }) });
      pushToast('success', `${row.label} ${row.enabled ? 'turned off' : 'turned on'}.`);
      load();
    } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not change the template.'); }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const r = await apiFetch<{ provider: string }>('/api/admin/email/test-send', { method: 'POST', body: JSON.stringify({ to: testTo }) });
      pushToast('success', `Test email accepted by ${r.provider}.`);
      setTestTo('');
    } catch (e) { pushToast('error', e instanceof Error ? e.message : 'The test send failed.'); }
    finally { setTesting(false); }
  };

  const openPreview = async (row: TemplateRow) => {
    try {
      const p = await apiFetch<{ subject: string; html: string }>(`/api/admin/email/templates/${row.key}/preview`);
      setPreview({ key: row.key, subject: p.subject, html: p.html });
    } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not render the preview.'); }
  };

  const cards: Array<[string, number]> = [
    ['Total emails', summary?.total ?? 0],
    ['Sent', countOf(summary?.by_status, 'sent')],
    ['Queued', countOf(summary?.by_status, 'queued') + countOf(summary?.by_status, 'sending')],
    ['Failed', countOf(summary?.by_status, 'failed')],
    ['Patients', countOf(summary?.by_account_type, 'patient')],
    ['Hospitals', countOf(summary?.by_account_type, 'hospital')],
    ['Organizations', countOf(summary?.by_account_type, 'insurer')],
    ['Providers', countOf(summary?.by_account_type, 'provider')],
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-[#123047]">{value}</p>
          </div>
        ))}
      </div>

      <p className="text-xs text-slate-500">
        Sending through <b>{summary?.provider ?? 'unknown'}</b>{summary?.provider_note ? ` (${summary.provider_note})` : ''}. Every registration email is recorded here with its delivery state; a failed one can be retried without re-registering anyone.
      </p>

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <div className="min-w-0 flex-1">
          <label htmlFor="test-email" className="text-xs font-semibold text-slate-700">Send a test email</label>
          <input id="test-email" type="email" placeholder="you@example.com" value={testTo} onChange={(e) => setTestTo(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:max-w-xs" />
        </div>
        <button onClick={sendTest} disabled={testing || !testTo.trim()} className="inline-flex items-center gap-1 rounded-lg bg-[#087F8C] px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
          {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send test
        </button>
      </div>

      <section className="space-y-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-[#123047]"><Mail className="h-4 w-4 text-[#087F8C]" /> Recent email activity</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-100">
            <thead className="bg-slate-50"><tr>{['To', 'Type', 'Email', 'Status', 'When', ''].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-slate-600">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(summary?.recent ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-800">{r.to_email}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-600">{TYPE_LABEL[r.account_type] ?? r.account_type}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-600">{r.template}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm"><span className={`rounded-full px-2.5 py-0.5 text-xs ${STATUS_TONE[r.status] ?? 'bg-slate-100 text-slate-700'}`}>{r.status}</span></td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-600">{fmt(r.sent_at ?? r.created_at)}</td>
                  <td className="px-3 py-2.5 text-sm">{r.status === 'failed' && <button onClick={() => retry(r)} className="text-xs font-semibold text-[#087F8C] hover:underline">Retry</button>}</td>
                </tr>
              ))}
              {(summary?.recent ?? []).length === 0 && <tr><td colSpan={6} className="px-3 py-5 text-sm text-slate-500">No email has been sent yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-[#123047]"><Send className="h-4 w-4 text-[#087F8C]" /> Email log</h2>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Search email log" placeholder="Search address, subject or template" value={q} onChange={(e) => setQ(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:w-64" />
            <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-2 text-sm">
              <option value="">All statuses</option>
              {['queued', 'sending', 'sent', 'failed', 'skipped'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select aria-label="Filter by account type" value={accountType} onChange={(e) => setAccountType(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-2 text-sm">
              <option value="">All account types</option>
              {['patient', 'hospital', 'insurer', 'provider', 'system'].map((s) => <option key={s} value={s}>{TYPE_LABEL[s] ?? s}</option>)}
            </select>
            <button onClick={load} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Refresh</button>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="min-w-full divide-y divide-slate-100">
            <thead className="bg-slate-50"><tr>{['When', 'Recipient', 'Type', 'Template', 'Status', 'Tries', 'Last error', ''].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-slate-600">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-600">{fmt(r.created_at)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-800">{r.to_email}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-600">{TYPE_LABEL[r.account_type] ?? r.account_type}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-600">{r.template}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm"><span className={`rounded-full px-2.5 py-0.5 text-xs ${STATUS_TONE[r.status] ?? 'bg-slate-100 text-slate-700'}`}>{r.status}</span></td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm text-slate-600">{r.attempts}</td>
                  <td className="max-w-[220px] truncate px-3 py-2.5 text-xs text-red-700" title={r.last_error ?? ''}>{r.last_error ?? ''}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-sm">
                    <div className="flex gap-3">
                      {(r.status === 'failed' || r.status === 'skipped') && <button onClick={() => retry(r)} className="text-xs font-semibold text-[#087F8C] hover:underline">Retry</button>}
                      {r.status === 'sent' && <button onClick={() => resend(r)} className="text-xs font-semibold text-slate-600 hover:underline">Resend</button>}
                    </div>
                  </td>
                </tr>
              ))}
              {logs.length === 0 && <tr><td colSpan={8} className="px-3 py-5 text-sm text-slate-500">No emails match this filter.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[#123047]">Notification categories</h2>
        <p className="text-xs text-slate-500">Turning a category off stops new messages of that kind. Nothing already sent is affected.</p>
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {templates.map((t) => (
            <div key={t.key} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#123047]">{t.label}</p>
                <p className="text-xs text-slate-500">Subject: {t.subject}</p>
              </div>
              <div className="flex items-center gap-3">
                <button onClick={() => openPreview(t)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#087F8C] hover:underline"><Eye className="h-3.5 w-3.5" /> Preview</button>
                <button onClick={() => toggle(t)} role="switch" aria-checked={t.enabled} aria-label={`${t.label} ${t.enabled ? 'on' : 'off'}`}
                  className={`relative h-6 w-11 rounded-full transition ${t.enabled ? 'bg-[#087F8C]' : 'bg-slate-300'}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${t.enabled ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {preview && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label="Email template preview">
          <div className="my-6 w-full max-w-2xl rounded-xl bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-4">
              <div><p className="text-sm font-semibold text-[#123047]">Preview</p><p className="text-xs text-slate-500">Subject: {preview.subject}</p></div>
              <button onClick={() => setPreview(null)} aria-label="Close preview" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </div>
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[600px] w-full rounded-b-xl" />
          </div>
        </div>
      )}
    </div>
  );
};
