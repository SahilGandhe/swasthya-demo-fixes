import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';

export const CATEGORY_OPTIONS: [string, string][] = [['lab_report', 'Lab reports'], ['prescription', 'Prescriptions'], ['discharge_summary', 'Discharge summaries'], ['radiology_dicom', 'Radiology'], ['consultation_note', 'Consultation notes']];
export const PURPOSE_OPTIONS: [string, string][] = [['treatment', 'Treatment or follow-up care'], ['second_opinion', 'Second opinion'], ['referral', 'Referral to this hospital'], ['insurance_claim', 'Insurance claim'], ['admission', 'Admission or procedure'], ['other', 'Other (add a note)']];
export const DURATION_OPTIONS: [number, string][] = [[1, '1 day'], [7, '7 days'], [30, '30 days'], [90, '90 days']];
export interface RequestDetails { purpose: string; purpose_note: string; categories: string[]; days: number }

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#102447] focus:outline-none focus:ring-2 focus:ring-[#1769E8]/40 focus:border-[#1769E8]';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

export const AccessRequestForm: React.FC<{ busy: boolean; insurer?: boolean; onSubmit: (d: RequestDetails) => void }> = ({ busy, insurer, onSubmit }) => {
  const [d, setD] = useState<RequestDetails>({ purpose: insurer ? 'insurance_claim' : 'treatment', purpose_note: '', categories: CATEGORY_OPTIONS.map(([k]) => k), days: 7 });
  const toggle = (k: string) => setD({ ...d, categories: d.categories.includes(k) ? d.categories.filter((c) => c !== k) : [...d.categories, k] });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(d); }} className="space-y-3 rounded-xl bg-slate-50 p-4">
      <p className="text-sm font-semibold text-[#102447]">Ask the patient for access</p>
      <p className="text-xs text-slate-600">The patient sees exactly what you write here, and decides. {insurer ? 'You will see a list of documents only, never the files.' : ''}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div><label htmlFor="ar-p" className={labelCls}>Why do you need it?</label>
          <select id="ar-p" className={inputCls} value={d.purpose} onChange={(e) => setD({ ...d, purpose: e.target.value })}>{PURPOSE_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="ar-d" className={labelCls}>For how long?</label>
          <select id="ar-d" className={inputCls} value={d.days} onChange={(e) => setD({ ...d, days: Number(e.target.value) })}>{DURATION_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      </div>
      <div><label htmlFor="ar-n" className={labelCls}>Note for the patient{d.purpose === 'other' ? '' : ' (optional)'}</label>
        <input id="ar-n" className={inputCls} maxLength={300} value={d.purpose_note} onChange={(e) => setD({ ...d, purpose_note: e.target.value })} required={d.purpose === 'other'} /></div>
      <fieldset><legend className={labelCls}>Which records?</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">{CATEGORY_OPTIONS.map(([k, l]) => (
          <label key={k} className="flex items-center gap-1.5 text-sm text-slate-700"><input type="checkbox" checked={d.categories.includes(k)} onChange={() => toggle(k)} />{l}</label>
        ))}</div></fieldset>
      <button className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1769E8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1257C4] disabled:opacity-60" disabled={busy || d.categories.length === 0}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} Send request</button>
    </form>
  );
};

export const fmtExpiry = (iso?: string | null) => iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export const catLabel = (c: string) => CATEGORY_OPTIONS.find(([k]) => k === c)?.[1] ?? c.replace(/_/g, ' ');
