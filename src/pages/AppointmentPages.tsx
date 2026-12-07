import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Clock, Hospital, Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { Panel, StatusChip } from '../components/ui';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#102447] focus:outline-none focus:ring-2 focus:ring-[#1769E8]/40 focus:border-[#1769E8]';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';
const btnCls = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#1769E8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1257C4] disabled:opacity-60';
const fmt = (d: string, t: string) => `${new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}, ${t}`;
const todayStr = () => new Date().toISOString().slice(0, 10);

interface Appt { id: string; requested_date: string; requested_time: string; reason: string; status: string; hospital_note: string | null; hospital_name: string; city: string }

export const PatientAppointments: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [hospitals, setHospitals] = useState<Array<{ id: string; name: string; city: string }>>([]);
  const [list, setList] = useState<Appt[] | null>(null);
  const [f, setF] = useState({ hospital_id: '', date: '', time: '10:00', reason: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => apiFetch<{ appointments: Appt[] }>('/api/appointments/mine').then((r) => setList(r.appointments)).catch((e) => setErr(e instanceof Error ? e.message : 'Could not load appointments.')), []);
  useEffect(() => { document.title = 'Appointments | SWASTHYA'; load(); apiFetch<{ hospitals: Array<{ id: string; name: string; city: string }> }>('/api/appointments/hospitals').then((r) => setHospitals(r.hospitals)).catch(() => {}); }, [load]);

  const book = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await apiFetch('/api/appointments', { method: 'POST', body: JSON.stringify(f) }); pushToast('success', 'Request sent. The hospital will confirm it.'); setF({ ...f, reason: '' }); await load(); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Could not send the request.'); } finally { setBusy(false); }
  };
  const cancel = async (id: string) => { try { await apiFetch(`/api/appointments/${id}/cancel`, { method: 'POST' }); pushToast('success', 'Appointment cancelled.'); await load(); } catch (x) { pushToast('error', x instanceof Error ? x.message : 'Could not cancel.'); } };
  const upcoming = (list ?? []).filter((a) => a.requested_date >= todayStr() && ['requested', 'confirmed'].includes(a.status));
  const past = (list ?? []).filter((a) => !upcoming.includes(a));

  return (
    <div className="max-w-5xl space-y-6">
      <div><h1 className="text-xl sm:text-2xl font-bold text-[#102447]">Appointments</h1><p className="text-sm text-slate-600">Ask a hospital for a time. It is a request until the hospital confirms it.</p></div>
      {err && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      <div className="grid gap-6 lg:grid-cols-5">
        <Panel title="Request an appointment" icon={CalendarDays} className="lg:col-span-2">
          <form onSubmit={book} className="space-y-3">
            <div><label htmlFor="a-h" className={labelCls}>Hospital</label>
              <select id="a-h" className={inputCls} value={f.hospital_id} onChange={(e) => setF({ ...f, hospital_id: e.target.value })} required>
                <option value="">{hospitals.length ? 'Select a hospital' : 'No hospitals available yet'}</option>
                {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}{h.city ? `, ${h.city}` : ''}</option>)}
              </select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label htmlFor="a-d" className={labelCls}>Date</label><input id="a-d" type="date" min={todayStr()} className={inputCls} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></div>
              <div><label htmlFor="a-t" className={labelCls}>Time</label><input id="a-t" type="time" className={inputCls} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} required /></div>
            </div>
            <div><label htmlFor="a-r" className={labelCls}>Reason (optional)</label><input id="a-r" maxLength={200} className={inputCls} placeholder="For example: follow-up visit" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></div>
            <button className={btnCls} disabled={busy || !f.hospital_id}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Send request</button>
          </form>
        </Panel>
        <div className="space-y-6 lg:col-span-3">
          <Panel title="Upcoming" icon={Clock}>
            {list === null ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" /> : upcoming.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-lg bg-slate-50 p-6 text-center"><Hospital className="h-8 w-8 text-[#9CC3FA]" /><p className="text-sm text-slate-600">No upcoming appointments. Send a request on the left.</p></div>
            ) : <ul className="divide-y divide-slate-100">{upcoming.map((a) => <Row key={a.id} a={a} onCancel={cancel} />)}</ul>}
          </Panel>
          {past.length > 0 && <Panel title="Earlier"><ul className="divide-y divide-slate-100">{past.map((a) => <Row key={a.id} a={a} />)}</ul></Panel>}
        </div>
      </div>
    </div>
  );
};

const Row: React.FC<{ a: Appt; onCancel?: (id: string) => void }> = ({ a, onCancel }) => (
  <li className="flex flex-wrap items-center justify-between gap-3 py-3">
    <div className="min-w-0"><p className="text-sm font-semibold text-[#102447]">{a.hospital_name}{a.city ? `, ${a.city}` : ''}</p><p className="text-xs text-slate-600">{fmt(a.requested_date, a.requested_time)}{a.reason ? ` · ${a.reason}` : ''}</p>{a.hospital_note && <p className="text-xs text-slate-500">Hospital note: {a.hospital_note}</p>}</div>
    <div className="flex items-center gap-2"><StatusChip status={a.status} />{onCancel && ['requested', 'confirmed'].includes(a.status) && <button onClick={() => onCancel(a.id)} className="text-xs font-semibold text-red-700 hover:underline">Cancel</button>}</div>
  </li>
);

interface HAppt extends Appt { full_name: string; health_id: string }
export const HospitalAppointments: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [list, setList] = useState<HAppt[] | null>(null);
  const load = useCallback(() => apiFetch<{ appointments: HAppt[] }>('/api/appointments/hospital').then((r) => setList(r.appointments)).catch(() => setList([])), []);
  useEffect(() => { document.title = 'Appointments | SWASTHYA'; load(); }, [load]);
  const decide = async (id: string, decision: string) => { try { await apiFetch(`/api/appointments/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision }) }); pushToast('success', 'Updated. The patient is notified.'); await load(); } catch (x) { pushToast('error', x instanceof Error ? x.message : 'Could not update.'); } };
  return (
    <div className="max-w-5xl space-y-6">
      <div><h1 className="text-xl sm:text-2xl font-bold text-[#102447]">Appointments</h1><p className="text-sm text-slate-600">Requests from patients. Confirm, decline or mark as done.</p></div>
      <Panel title="All requests" icon={CalendarDays}>
        {list === null ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" /> : list.length === 0 ? <div className="flex flex-col items-center gap-2 rounded-lg bg-slate-50 p-6 text-center"><CalendarDays className="h-8 w-8 text-[#9CC3FA]" /><p className="text-sm text-slate-600">No requests yet. Patients book from their Appointments page.</p></div> : (
          <ul className="divide-y divide-slate-100">{list.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0"><p className="text-sm font-semibold text-[#102447]">{a.full_name} <span className="font-mono text-xs font-normal text-slate-500">{a.health_id}</span></p><p className="text-xs text-slate-600">{fmt(a.requested_date, a.requested_time)}{a.reason ? ` · ${a.reason}` : ''}</p></div>
              <div className="flex items-center gap-2"><StatusChip status={a.status} />
                {a.status === 'requested' && <><button onClick={() => decide(a.id, 'confirm')} className="rounded-lg bg-[#1769E8] px-3 py-1.5 text-xs font-semibold text-white">Confirm</button><button onClick={() => decide(a.id, 'decline')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#102447]">Decline</button></>}
                {a.status === 'confirmed' && <button onClick={() => decide(a.id, 'complete')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#102447]">Mark done</button>}
              </div>
            </li>))}</ul>
        )}
      </Panel>
    </div>
  );
};
