import React from 'react';
import { Link } from 'react-router-dom';

export const StatCard: React.FC<{ icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode; hint?: string; to?: string; tone?: 'blue' | 'green' | 'amber' | 'slate' }> = ({ icon: Icon, label, value, hint, to, tone = 'blue' }) => {
  const tones = { blue: 'bg-[#E8F0FD] text-[#1769E8]', green: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', slate: 'bg-slate-100 text-slate-600' };
  const inner = (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:gap-3">
      <span className={`inline-flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}><Icon className="h-5 w-5" /></span>
      <div className="min-w-0"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-0.5 whitespace-nowrap text-2xl font-bold text-[#102447] leading-tight">{value}</p>{hint && <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}</div>
    </div>
  );
  const cls = 'block rounded-xl border border-slate-200 bg-white p-4 shadow-sm';
  return to ? <Link to={to} className={`${cls} hover:border-[#1769E8]`}>{inner}</Link> : <div className={cls}>{inner}</div>;
};

export const Panel: React.FC<{ title: string; icon?: React.ComponentType<{ className?: string }>; action?: { to: string; label: string }; children: React.ReactNode; className?: string }> = ({ title, icon: Icon, action, children, className = '' }) => (
  <section className={`rounded-xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-base font-semibold text-[#102447]">{Icon && <Icon className="h-4 w-4 text-[#1769E8]" />}{title}</h2>
      {action && <Link to={action.to} className="text-xs font-semibold text-[#1769E8] hover:underline">{action.label}</Link>}
    </div>
    {children}
  </section>
);

/** Plain vertical bar chart from real counts. Shows an empty message when there is nothing to plot. */
export const BarChart: React.FC<{ data: Array<{ label: string; value: number }>; empty: string; unit?: string }> = ({ data, empty, unit = '' }) => {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (data.length === 0 || data.every((d) => d.value === 0)) return <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">{empty}</p>;
  return (
    <div role="img" aria-label={data.map((d) => `${d.label}: ${d.value}${unit}`).join(', ')}>
      <div className="flex h-40 items-end gap-3 border-b border-slate-200 px-1">
        {data.map((d) => (
          <div key={d.label} className="flex flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs font-semibold text-[#102447]">{d.value}</span>
            <div className="w-full max-w-[44px] rounded-t-md bg-[#1769E8]" style={{ height: `${Math.max(6, (d.value / max) * 100)}px`, maxHeight: '110px' }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3 px-1">{data.map((d) => <span key={d.label} className="flex-1 text-center text-[11px] text-slate-500">{d.label}</span>)}</div>
    </div>
  );
};

export const ListBars: React.FC<{ data: Array<{ label: string; value: number }>; empty: string }> = ({ data, empty }) => {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (total === 0) return <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="space-y-3">{data.map((d) => (
      <li key={d.label} className="text-sm">
        <div className="flex justify-between"><span className="text-slate-600">{d.label}</span><span className="font-semibold text-[#102447]">{d.value}</span></div>
        <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-[#1769E8]" style={{ width: `${(d.value / total) * 100}%` }} /></div>
      </li>
    ))}</ul>
  );
};

export const monthLabel = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short' }); };
export const CATNAME: Record<string, string> = { lab_report: 'Lab report', prescription: 'Prescription', discharge_summary: 'Discharge summary', radiology_dicom: 'Radiology', consultation_note: 'Consultation note' };
export const StatusChip: React.FC<{ status: string }> = ({ status }) => {
  const m: Record<string, string> = { requested: 'bg-amber-50 text-amber-800 border-amber-200', confirmed: 'bg-emerald-50 text-emerald-800 border-emerald-200', declined: 'bg-red-50 text-red-700 border-red-200', cancelled: 'bg-slate-100 text-slate-600 border-slate-200', completed: 'bg-blue-50 text-blue-800 border-blue-200' };
  return <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${m[status] ?? m.cancelled}`}>{status === 'requested' ? 'Waiting' : status}</span>;
};
