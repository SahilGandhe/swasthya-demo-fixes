import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FileUp, Loader2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { BrandLogo } from '../components/BrandLogo';
import { AccessRequestForm, fmtExpiry, catLabel, type RequestDetails } from '../components/AccessRequestForm';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#102447] focus:outline-none focus:ring-2 focus:ring-[#1769E8]/40 focus:border-[#1769E8]';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';
const btnCls = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#1769E8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1257C4] disabled:opacity-60';
const CATS: [string, string][] = [['lab_report', 'Lab report'], ['prescription', 'Prescription'], ['discharge_summary', 'Discharge summary'], ['radiology_dicom', 'Radiology'], ['consultation_note', 'Consultation note']];

export const HospitalRegisterPage: React.FC = () => {
  const nav = useNavigate();
  const { pushToast } = useAuthStore();
  const [f, setF] = useState({ hospital_name: '', city: '', staff_name: '', email: '', password: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.title = 'Hospital registration | SWASTHYA'; }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await apiFetch('/api/hospital/register', { method: 'POST', body: JSON.stringify(f) });
      pushToast('success', 'Hospital registered. Sign in to continue.');
      nav('/');
    } catch (x) { setErr(x instanceof Error ? x.message : 'Could not register.'); } finally { setBusy(false); }
  };
  return (
    <div className="min-h-screen bg-[#F5F8FE]">
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center"><Link to="/"><BrandLogo variant="default" size="md" /></Link></header>
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="text-2xl font-bold text-[#102447]">Register your hospital</h1>
        <p className="mt-1 text-sm text-slate-600">Free for hospitals and patients. You can add reports to a patient's profile with their Health ID. You see only what you upload, unless the patient approves more.</p>
        <form onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div><label htmlFor="h-n" className={labelCls}>Hospital name</label><input id="h-n" className={inputCls} value={f.hospital_name} onChange={(e) => setF({ ...f, hospital_name: e.target.value })} required minLength={2} /></div>
          <div><label htmlFor="h-c" className={labelCls}>City</label><input id="h-c" className={inputCls} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} required /></div>
          <div><label htmlFor="h-s" className={labelCls}>Your name</label><input id="h-s" className={inputCls} value={f.staff_name} onChange={(e) => setF({ ...f, staff_name: e.target.value })} required /></div>
          <div><label htmlFor="h-e" className={labelCls}>Work email</label><input id="h-e" type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></div>
          <div><label htmlFor="h-p" className={labelCls}>Password (10+ characters)</label><input id="h-p" type="password" className={inputCls} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={10} /></div>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <button className={`${btnCls} w-full`} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Register hospital</button>
        </form>
      </main>
    </div>
  );
};

interface DocRow { id: string; title: string; category: string; document_date: string; facility_name?: string }
interface Lookup { health_id: string; full_name: string; date_of_birth: string; gender: string; blood_group: string; claimed: boolean; govt_id_on_file: string | null; access: string; my_uploads: DocRow[]; all_documents: DocRow[]; profile_status?: string; grant?: { purpose: string; categories: string[]; expires_at: string | null } | null; last_request?: { status: string; end_reason: string | null } | null }
interface Me { hospital: { name: string; city: string }; staff_name: string; total_uploads: number; usage?: { patients_with_uploads: number; requests_sent: number; waiting: number; access_active: number; declined: number; ended: number } }

export const HospitalPortal: React.FC<{ heading?: string; showStats?: boolean; uploadOnly?: boolean }> = ({ heading, showStats = true, uploadOnly = false }) => {
  const { pushToast } = useAuthStore();
  const [sp] = useSearchParams();
  const [me, setMe] = useState<Me | null>(null);
  const [hid, setHid] = useState('');
  const [p, setP] = useState<Lookup | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'lookup' | 'create'>('lookup');
  const [created, setCreated] = useState<string | null>(null);
  const [np, setNp] = useState({ full_name: '', date_of_birth: '', gender: '', blood_group: '', govt_id_type: 'aadhaar', govt_id_number: '', consent_confirmed: false });
  const [up, setUp] = useState({ title: '', category: 'lab_report', document_date: new Date().toISOString().slice(0, 10), notes: '' });
  const [file, setFile] = useState<File | null>(null);

  const loadMe = () => apiFetch<Me>('/api/hospital/me').then(setMe).catch(() => {});
  useEffect(() => { document.title = 'Hospital desk | SWASTHYA'; loadMe(); const q = sp.get('id'); if (q) { setHid(q); look(q); } // eslint-disable-next-line
  }, []);

  const look = async (id = hid) => {
    setBusy(true); setErr(null); setP(null);
    try { setP(await apiFetch<Lookup>(`/api/hospital/patient/${encodeURIComponent(id.trim().toUpperCase())}`)); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Lookup failed.'); } finally { setBusy(false); }
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await apiFetch<{ health_id: string }>('/api/hospital/patients', { method: 'POST', body: JSON.stringify(np) });
      setCreated(r.health_id); setHid(r.health_id); setNp({ ...np, full_name: '', govt_id_number: '', consent_confirmed: false });
      await look(r.health_id); setView('lookup');
      pushToast('success', `Profile created: ${r.health_id}`);
    } catch (x) { setErr(x instanceof Error ? x.message : 'Could not create profile.'); } finally { setBusy(false); }
  };
  const upload = async (e: React.FormEvent) => {
    e.preventDefault(); if (!p || !file) return; setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      fd.append('health_id', p.health_id); fd.append('title', up.title); fd.append('category', up.category);
      fd.append('document_date', up.document_date); if (up.notes) fd.append('notes', up.notes); fd.append('file', file);
      await apiFetch('/api/hospital/upload', { method: 'POST', body: fd, isFormData: true });
      pushToast('success', 'Report added to the patient profile.');
      setUp({ ...up, title: '', notes: '' }); setFile(null); await look(p.health_id); loadMe();
    } catch (x) { setErr(x instanceof Error ? x.message : 'Upload failed.'); } finally { setBusy(false); }
  };
  const request = async (d: RequestDetails) => {
    if (!p) return; setBusy(true); setErr(null);
    try { await apiFetch('/api/hospital/access-requests', { method: 'POST', body: JSON.stringify({ health_id: p.health_id, ...d }) }); pushToast('success', 'Request sent. The patient approves it from their login.'); await look(p.health_id); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Could not send the request.'); } finally { setBusy(false); }
  };

  const docList = (docs: DocRow[]) => docs.length === 0 ? <p className="text-sm text-slate-500">Nothing here yet.</p> : (
    <ul className="divide-y divide-slate-100">{docs.map((d) => (
      <li key={d.id} className="py-2 text-sm"><span className="font-medium text-[#102447]">{d.title}</span> <span className="text-slate-500">· {catLabel(d.category)} · {d.document_date}{d.facility_name ? ` · ${d.facility_name}` : ''}</span></li>
    ))}</ul>
  );

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-[#102447]">{heading ?? (me ? me.hospital.name : 'Hospital desk')}</h1>
        <p className="text-sm text-slate-600">{uploadOnly ? 'Find the patient by Health ID, then add a PDF, PNG or JPG report to their profile.' : heading ? '' : me ? `${me.hospital.city} · signed in as ${me.staff_name} · ${me.total_uploads} ${me.total_uploads === 1 ? 'report' : 'reports'} uploaded` : ''}</p>
      </div>
      {showStats && me?.usage && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([['Reports uploaded', me.total_uploads], ['Patients with reports', me.usage.patients_with_uploads], ['Access requests sent', me.usage.requests_sent], ['Waiting / active now', `${me.usage.waiting} / ${me.usage.access_active}`]] as Array<[string, string | number]>).map(([l, v]) => (
            <div key={l} className="rounded-xl border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-500">{l}</dt><dd className="mt-0.5 text-xl font-bold text-[#102447]">{v}</dd></div>
          ))}
        </dl>
      )}
      <div className="flex gap-2">
        <button onClick={() => { setView('lookup'); setErr(null); }} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${view === 'lookup' ? 'bg-[#1769E8] text-white' : 'bg-white border border-slate-300 text-[#102447]'}`}>Find patient</button>
        {!uploadOnly && <button onClick={() => { setView('create'); setErr(null); }} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${view === 'create' ? 'bg-[#1769E8] text-white' : 'bg-white border border-slate-300 text-[#102447]'}`}>New patient</button>}
      </div>
      {err && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}

      {view === 'create' ? (
        <form onSubmit={create} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-sm text-slate-600">Create a profile for a patient who is in front of you. It is free for the patient. They can claim it later with their Health ID and date of birth.</p>
          <div><label htmlFor="n-n" className={labelCls}>Patient full name</label><input id="n-n" className={inputCls} value={np.full_name} onChange={(e) => setNp({ ...np, full_name: e.target.value })} required minLength={2} /></div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-3 sm:col-span-1"><label htmlFor="n-d" className={labelCls}>Date of birth</label><input id="n-d" type="date" className={inputCls} value={np.date_of_birth} onChange={(e) => setNp({ ...np, date_of_birth: e.target.value })} required /></div>
            <div className="col-span-3 sm:col-span-1"><label htmlFor="n-g" className={labelCls}>Gender</label><select id="n-g" className={inputCls} value={np.gender} required onChange={(e) => setNp({ ...np, gender: e.target.value })}><option value="">Select</option>{['Female', 'Male', 'Other'].map((g) => <option key={g}>{g}</option>)}</select></div>
            <div className="col-span-3 sm:col-span-1"><label htmlFor="n-b" className={labelCls}>Blood group</label><select id="n-b" className={inputCls} value={np.blood_group} onChange={(e) => setNp({ ...np, blood_group: e.target.value })}>{['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((g) => <option key={g} value={g}>{g || 'Unknown'}</option>)}</select></div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-3 sm:col-span-1"><label htmlFor="n-t" className={labelCls}>Govt ID type</label><select id="n-t" className={inputCls} value={np.govt_id_type} onChange={(e) => setNp({ ...np, govt_id_type: e.target.value })}><option value="aadhaar">Aadhaar</option><option value="pan">PAN</option></select></div>
            <div className="col-span-3 sm:col-span-2"><label htmlFor="n-i" className={labelCls}>ID number</label><input id="n-i" className={inputCls} autoComplete="off" value={np.govt_id_number} onChange={(e) => setNp({ ...np, govt_id_number: e.target.value })} required /></div>
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" className="mt-0.5" checked={np.consent_confirmed} onChange={(e) => setNp({ ...np, consent_confirmed: e.target.checked })} required /><span>The patient is present and agrees to create a SWASTHYA profile. Only the last 4 digits of the ID and a one-way code are kept.</span></label>
          <button className={btnCls} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Create profile</button>
        </form>
      ) : (
        <>
          {created && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Profile created. Health ID: <b>{created}</b>. Give this ID to the patient. The profile is under review (usually within 24 hours) before uploads open.</p>}
          <form onSubmit={(e) => { e.preventDefault(); look(); }} className="flex gap-2">
            <input aria-label="Health ID" className={inputCls} placeholder="Health ID, like SW-XXXX" value={hid} onChange={(e) => setHid(e.target.value)} required />
            <button className={btnCls} disabled={busy}>Find</button>
          </form>
          {!p && uploadOnly && !busy && <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-[#9CC3FA] bg-white p-10 text-center"><FileUp className="h-10 w-10 text-[#1769E8]" /><p className="text-sm font-semibold text-[#102447]">Enter a Health ID to start</p><p className="text-xs text-slate-500">Uploads open once the patient profile is approved.</p></div>}
          {p && (
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5">
              <div>
                <p className="text-lg font-semibold text-[#102447]">{p.full_name}</p>
                <p className="text-sm text-slate-600">{p.health_id} · {p.gender} · DOB {p.date_of_birth}{p.blood_group ? ` · ${p.blood_group}` : ''}</p>
                <p className="text-xs text-slate-500">{p.govt_id_on_file ? `ID on file: ${p.govt_id_on_file}` : 'No ID on file'} · {p.claimed ? 'Claimed by the patient' : 'Not claimed yet'}</p>
              </div>
              {p.profile_status && p.profile_status !== 'approved' && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This profile is waiting for review (usually within 24 hours). Uploads and access requests open once it is approved.</p>}
              <form onSubmit={upload} className="space-y-3 rounded-xl bg-slate-50 p-4">
                <p className="text-sm font-semibold text-[#102447]">Add a report</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div><label htmlFor="u-t" className={labelCls}>Title</label><input id="u-t" className={inputCls} value={up.title} onChange={(e) => setUp({ ...up, title: e.target.value })} required maxLength={200} /></div>
                  <div><label htmlFor="u-c" className={labelCls}>Type</label><select id="u-c" className={inputCls} value={up.category} onChange={(e) => setUp({ ...up, category: e.target.value })}>{CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
                  <div><label htmlFor="u-d" className={labelCls}>Report date</label><input id="u-d" type="date" className={inputCls} value={up.document_date} onChange={(e) => setUp({ ...up, document_date: e.target.value })} required /></div>
                  <div><label htmlFor="u-f" className={labelCls}>File (PDF, PNG or JPG)</label><input id="u-f" type="file" accept=".pdf,.png,.jpg,.jpeg" className="text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required /></div>
                </div>
                <button className={btnCls} disabled={busy || !file || (!!p.profile_status && p.profile_status !== 'approved')}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Upload to profile</button>
              </form>
              <div><p className="mb-1 text-sm font-semibold text-[#102447]">Reports from this hospital</p>{docList(p.my_uploads)}</div>
              <div>
                <p className="mb-1 text-sm font-semibold text-[#102447]">Full record</p>
                {p.access === 'approved' ? (<>
                  {p.grant && <p className="mb-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">Allowed by the patient: {p.grant.categories.map(catLabel).join(', ')}. Ends {fmtExpiry(p.grant.expires_at)}.</p>}
                  {docList(p.all_documents)}</>) : p.access === 'pending' ? <p className="text-sm text-amber-700">Waiting for the patient to approve.</p> : (
                  <div className="space-y-2">
                    <p className="text-sm text-slate-600">{p.last_request?.status === 'denied' ? 'The patient declined the last request. ' : p.last_request?.end_reason === 'expired' ? 'The last access ended on its date. ' : p.last_request?.status === 'revoked' ? 'The patient took back access. ' : ''}Other hospitals' reports stay hidden unless the patient approves.</p>
                    <AccessRequestForm busy={busy} onSubmit={request} />
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
