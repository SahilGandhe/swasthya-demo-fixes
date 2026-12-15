import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { EmailAutomationPanel } from '../components/EmailAutomationPanel';

type Tab = 'overview' | 'users' | 'sessions' | 'logs' | 'profiles' | 'hospitals' | 'email' | 'support' | 'system';
const TABS: Array<[Tab, string]> = [['overview', 'Overview'], ['users', 'Users'], ['sessions', 'QR sessions'], ['logs', 'Access log'], ['profiles', 'Profiles'], ['hospitals', 'Hospitals & insurers'], ['email', 'Email automation'], ['support', 'Support'], ['system', 'System']];
const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '-');
const th = 'px-3 py-2 text-left text-xs font-semibold text-slate-600 whitespace-nowrap';
const td = 'px-3 py-2.5 text-sm text-slate-800 whitespace-nowrap';
const Table: React.FC<{ head: string[]; children: React.ReactNode; empty?: string; count: number }> = ({ head, children, empty, count }) => (
  <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
    <table className="min-w-full divide-y divide-slate-100">
      <thead className="bg-slate-50"><tr>{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{children}</tbody>
    </table>
    {count === 0 && <p className="p-5 text-sm text-slate-500">{empty ?? 'Nothing to show.'}</p>}
  </div>
);

const ConsentMetrics: React.FC = () => {
  const [m, setM] = useState<Record<string, number> | null>(null);
  useEffect(() => { apiFetch<Record<string, number>>('/api/admin/consent-metrics').then(setM).catch(() => {}); }, []);
  if (!m) return null;
  const rows: Array<[string, number]> = [['Access requests made', m.requested], ['Waiting for the patient', m.waiting], ['Access active now', m.active_now], ['Approved so far', m.approved_ever], ['Declined by patients', m.declined], ['Stopped by patients', m.stopped_by_patient], ['Ended when time ran out', m.ended_by_time], ['Record lists opened by organisations', m.record_list_opens]];
  return (
    <section className="space-y-2"><h2 className="text-base font-semibold text-[#123047]">Consent</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{rows.map(([l, v]) => (
        <div key={l} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-xs text-slate-500">{l}</p><p className="mt-1 text-2xl font-bold text-[#123047]">{v}</p></div>))}</div>
      <p className="text-xs text-slate-500">Counts from the real request history. {m.audit_rows} entries in the tamper-evident audit log.</p></section>
  );
};

export const SuperAdminDashboard: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [tab, setTab] = useState<Tab>('overview');
  const [data, setData] = useState<any>(null);
  const [dataTab, setDataTab] = useState<Tab | null>(null);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    // The email panel loads its own data (summary, log and templates in parallel).
    if (tab === 'email') { setLoading(false); return; }
    setLoading(true);
    const url = { overview: '/api/admin/overview', users: `/api/admin/users?q=${encodeURIComponent(q)}`, sessions: '/api/admin/sessions', logs: '/api/admin/access-logs', profiles: '/api/admin/profiles', hospitals: '/api/admin/hospitals', support: '/api/admin/support', system: '/api/admin/system' }[tab];
    try { const d = await apiFetch(url); setData(d); setDataTab(tab); } catch (e) { setData(null); setDataTab(null); pushToast('error', e instanceof Error ? e.message : 'Could not load.'); }
    finally { setLoading(false); }
  }, [tab, q, pushToast]);
  useEffect(() => { const t = setTimeout(load, tab === 'users' ? 250 : 0); return () => clearTimeout(t); }, [load, tab]);

  const act = async (url: string, method: string, body?: unknown, msg = 'Done.') => {
    try { await apiFetch(url, { method, body: body ? JSON.stringify(body) : undefined }); pushToast('success', msg); load(); }
    catch (e) { pushToast('error', e instanceof Error ? e.message : 'Action failed.'); }
  };

  return (
    <div className="max-w-6xl space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#123047]">Admin panel</h1>
        <p className="text-sm text-slate-600 mt-1">Accounts and activity. Medical records are never shown here, and your actions are logged.</p>
      </div>
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px ${tab === k ? 'border-[#087F8C] text-[#087F8C]' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{l}</button>
        ))}
      </div>
      {loading && dataTab !== tab && tab !== 'email' && <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading</div>}

      {tab === 'email' && <EmailAutomationPanel />}

      {data && dataTab === tab && tab === 'overview' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {([['Patients', data.counts.users], ['Active accounts', data.counts.active_users], ['Suspended', data.counts.suspended_users], ['Active QR sessions', data.counts.active_sessions], ['QR sessions created', data.counts.total_sessions], ['Successful viewer opens', data.counts.viewer_accesses], ['Open support requests', data.counts.open_requests]] as Array<[string, number]>).map(([l, v]) => (
            <div key={l} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-xs text-slate-500">{l}</p><p className="mt-1 text-2xl font-bold text-[#123047]">{v}</p></div>
          ))}
        </div>
      )}

      {data && dataTab === tab && tab === 'overview' && <ConsentMetrics />}

      {data && dataTab === tab && tab === 'users' && (<>
        <input aria-label="Search users" placeholder="Search name, email or Health ID" value={q} onChange={(e) => setQ(e.target.value)} className="w-full sm:w-80 rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
        <Table head={['Name', 'Health ID', 'Email', 'Joined', 'Status', '']} count={data.users.length}>
          {data.users.map((u: any) => (
            <tr key={u.id}><td className={td}>{u.full_name}</td><td className={`${td} font-mono`}>{u.health_id ?? '-'}</td><td className={td}>{u.email ?? '-'}</td><td className={td}>{fmt(u.created_at)}</td>
              <td className={td}><span className={`rounded-full px-2.5 py-0.5 text-xs ${u.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>{u.status}</span></td>
              <td className={td}>{u.status === 'deleted' ? <span className="text-xs text-slate-500">Deleted by owner</span> : <button className="text-xs font-semibold text-[#087F8C] hover:underline" onClick={() => {
                const next = u.status === 'active' ? 'suspended' : 'active';
                if (next === 'suspended' && !window.confirm(`Suspend ${u.full_name}? They are signed out and their QR sessions are revoked.`)) return;
                act(`/api/admin/users/${u.id}/status`, 'PATCH', { status: next }, next === 'active' ? 'Account reactivated.' : 'Account suspended.');
              }}>{u.status === 'active' ? 'Suspend' : 'Reactivate'}</button>}</td></tr>
          ))}
        </Table></>)}

      {data && dataTab === tab && tab === 'sessions' && (
        <Table head={['Label', 'Health ID', 'Created', 'Expires', 'Opens', 'State', '']} count={data.sessions.length} empty="No QR sessions yet.">
          {data.sessions.map((s: any) => (
            <tr key={s.id}><td className={td}>{s.label}</td><td className={`${td} font-mono`}>{s.health_id ?? '-'}</td><td className={td}>{fmt(s.created_at)}</td><td className={td}>{fmt(s.expires_at)}</td><td className={td}>{s.access_count}</td><td className={`${td} capitalize`}>{s.state}</td>
              <td className={td}>{s.state === 'active' && <button className="text-xs font-semibold text-red-700 hover:underline" onClick={() => window.confirm('Revoke this QR session now?') && act(`/api/admin/sessions/${s.id}/revoke`, 'POST', undefined, 'Session revoked.')}>Revoke</button>}</td></tr>
          ))}
        </Table>)}

      {data && dataTab === tab && tab === 'logs' && (
        <Table head={['When', 'Health ID', 'Event', 'Result']} count={data.logs.length} empty="No access events yet.">
          {data.logs.map((l: any) => (<tr key={l.id}><td className={td}>{fmt(l.accessed_at)}</td><td className={`${td} font-mono`}>{l.health_id ?? '-'}</td><td className={td}>{String(l.event_type).replace(/_/g, ' ')}</td><td className={td}>{String(l.status).replace(/_/g, ' ')}</td></tr>))}
        </Table>)}

      {data && dataTab === tab && tab === 'profiles' && (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">New profiles wait here. Approving is a manual look at the details given. It is not a government verification.</p>
          {(data.profiles ?? []).length === 0 && <p className="text-sm text-slate-500">No profiles waiting.</p>}
          {(data.profiles ?? []).map((r: any) => (
            <div key={r.patient_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4">
              <div><p className="text-sm font-semibold text-[#123047]">{r.full_name} <span className="font-mono text-xs text-slate-500">{r.health_id}</span></p><p className="text-xs text-slate-500">DOB {r.date_of_birth} · {r.govt_id_type === 'pan' ? 'PAN' : 'Aadhaar'} ****{r.govt_id_last4} · made by {r.created_by === 'hospital' ? 'a hospital' : 'the patient'} · asked {String(r.profile_requested_at).slice(0, 10)}</p></div>
              <div className="flex gap-2">
                <button onClick={() => act(`/api/admin/profiles/${r.patient_id}/decide`, 'POST', { decision: 'approved' }, 'Profile approved.')} className="rounded-lg bg-[#087F8C] px-3 py-1.5 text-xs font-semibold text-white">Approve</button>
                <button onClick={() => act(`/api/admin/profiles/${r.patient_id}/decide`, 'POST', { decision: 'rejected' }, 'Profile rejected.')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">Reject</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {data && dataTab === tab && tab === 'hospitals' && (
        <div className="space-y-3">
          {(data.hospitals ?? []).length === 0 && <p className="text-sm text-slate-500">No hospitals registered.</p>}
          {(data.hospitals ?? []).map((h: any) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4">
              <div>
                <p className="text-sm font-semibold text-[#123047]">{h.name} {h.hospital_code && <span className="ml-1 font-mono text-xs text-slate-500">{h.hospital_code}</span>}</p>
                <p className="text-xs text-slate-500">{h.org_type === 'insurer' ? 'Insurer' : 'Hospital'} · {h.city} · {h.status} · {h.uploads ?? 0} uploads</p>
                <p className="mt-1 text-xs">
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${h.verification_status === 'approved' ? 'bg-emerald-50 text-emerald-800' : h.verification_status === 'rejected' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-800'}`}>
                    {h.verification_status === 'approved' ? 'Verified' : h.verification_status === 'rejected' ? 'Rejected' : 'Pending verification'}
                  </span>
                  <span className="ml-2 text-slate-500">This is the status shown in its confirmation email and PDF.</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {h.verification_status !== 'approved' && <button onClick={() => act(`/api/admin/hospitals/${h.id}/verify`, 'POST', { decision: 'approved' }, 'Registration approved.')} className="rounded-lg bg-[#087F8C] px-3 py-1.5 text-xs font-semibold text-white">Approve registration</button>}
                {h.verification_status !== 'rejected' && <button onClick={() => act(`/api/admin/hospitals/${h.id}/verify`, 'POST', { decision: 'rejected' }, 'Registration rejected.')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">Reject</button>}
                <button onClick={() => act(`/api/admin/hospitals/${h.id}`, 'PATCH', { status: h.status === 'active' ? 'suspended' : 'active' }, 'Hospital updated.')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">{h.status === 'active' ? 'Suspend' : 'Re-activate'}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {data && dataTab === tab && tab === 'support' && (
        <div className="space-y-3">
          {data.tickets.length === 0 && <p className="text-sm text-slate-500">No support requests.</p>}
          {data.tickets.map((t: any) => (
            <div key={t.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="text-sm font-semibold text-[#123047]">{t.subject}</p><p className="text-xs text-slate-500">{t.user_name} · {t.category.replace('_', ' ')} · {fmt(t.created_at)}</p></div>
                <select aria-label="Status" value={t.status} onChange={(e) => act(`/api/admin/support/${t.id}`, 'PATCH', { status: e.target.value }, 'Status updated.')} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs">
                  {['open', 'in_progress', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                </select>
              </div>
              <p className="mt-2 text-sm text-slate-700 whitespace-pre-wrap break-words">{t.description}</p>
            </div>
          ))}
          {data.messages?.length > 0 && <h2 className="pt-4 text-base font-semibold text-[#123047]">Contact form messages</h2>}
          {data.messages?.map((m: any) => (
            <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-semibold text-[#123047]">{m.name} <span className="font-normal text-slate-500">· {m.email} · {fmt(m.created_at)}</span></p>
              <p className="mt-2 text-sm text-slate-700 whitespace-pre-wrap break-words">{m.message}</p>
            </div>
          ))}
        </div>)}

      {data && dataTab === tab && tab === 'system' && (
        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1.5">
            <p>Database: <b>{data.database}</b></p><p>Uptime: <b>{Math.round(data.uptime_seconds / 60)} min</b></p>
            <p>Stored documents: <b>{data.documents.count}</b> ({(data.documents.total_bytes / 1048576).toFixed(1)} MB)</p>
            <p>Free disk: <b>{data.disk_free_bytes == null ? 'unknown' : `${(data.disk_free_bytes / 1073741824).toFixed(1)} GB`}</b></p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1.5">
            <p>Audit chain: <b className={data.audit_chain?.ok ? 'text-emerald-700' : 'text-red-700'}>{data.audit_chain?.ok ? 'intact' : 'check failed'}</b></p>
            <p>Encryption keys: <b className={data.key_provider.production_grade ? 'text-emerald-700' : 'text-amber-700'}>{data.key_provider.production_grade ? 'from secret store' : 'demo key (not for real data)'}</b></p>
            <p>Email sending: <b className={data.email_provider === 'none' ? 'text-amber-700' : 'text-emerald-700'}>{data.email_provider === 'none' ? 'not set up (verification and reset links are not sent)' : data.email_provider}</b></p>
            <p>Error alerts: <b className={data.error_alerts ? 'text-emerald-700' : 'text-amber-700'}>{data.error_alerts ? 'on' : 'off (set ERROR_WEBHOOK_URL)'}</b></p>
            <p>Uptime monitoring: <b className={data.uptime_ping ? 'text-emerald-700' : 'text-amber-700'}>{data.uptime_ping ? 'on' : 'off (set UPTIME_PING_URL)'}</b></p>
            <p><a href="/api/admin/audit-export" download className="font-semibold text-[#087F8C] underline">Download audit log (CSV)</a></p>
            <p>Data storage: <b className={data.persistent_storage === false ? 'text-amber-700' : 'text-emerald-700'}>{data.persistent_storage === false ? 'not on a separate volume (resets on redeploy)' : data.persistent_storage ? 'separate volume' : 'unknown'}</b></p>
          </div>
        </div>)}
    </div>
  );
};
