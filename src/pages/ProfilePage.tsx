import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import type { Profile } from '../lib/profile';

const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown'];
const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#102447] focus:outline-none focus:ring-2 focus:ring-[#1769E8]/40 focus:border-[#1769E8]';
const labelCls = 'block text-xs font-semibold text-slate-600 mb-1';

const TagInput: React.FC<{ label: string; hint: string; values: string[]; onChange: (v: string[]) => void }> = ({ label, hint, values, onChange }) => {
  const [text, setText] = useState('');
  const add = () => {
    const v = text.trim();
    if (v && !values.includes(v) && values.length < 30) onChange([...values, v]);
    setText('');
  };
  return (
    <div>
      <label className={labelCls}>{label}</label>
      <div className="flex gap-2">
        <input className={inputCls} value={text} placeholder={hint} maxLength={120}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button type="button" onClick={add} className="shrink-0 rounded-lg border border-slate-300 px-3 text-sm font-medium text-[#1769E8] hover:bg-slate-50">Add</button>
      </div>
      {values.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {values.map((v) => (
            <li key={v} className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F0FD] border border-[#C9DBFA] px-3 py-1 text-xs text-[#1257C4]">
              {v}
              <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}><X className="w-3 h-3" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const { pushToast, user } = useAuthStore();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [form, setForm] = useState<Profile | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [med, setMed] = useState({ drug_name: '', dose: '', frequency: '' });
  const [medBusy, setMedBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const p = await apiFetch<Profile>('/api/me/profile');
      setProfile(p); setForm(p); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load your profile.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error && !form) return <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>;
  if (!form || !profile) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading your profile</div>;

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setForm({ ...form, [k]: v });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true); setError(null);
    try {
      const p = await apiFetch<Profile>('/api/me/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: form.full_name, date_of_birth: form.date_of_birth, gender: form.gender, blood_group: form.blood_group,
          emergency_contact_name: form.emergency_contact_name, emergency_contact_phone: form.emergency_contact_phone,
          allergies: form.allergies, conditions: form.conditions, notes: form.notes,
        }),
      });
      setProfile(p); setForm(p);
      if (user) {
        const updated = { ...user, full_name: p.full_name };
        localStorage.setItem('swasthya_user', JSON.stringify(updated));
        useAuthStore.setState({ user: updated });
      }
      pushToast('success', 'Profile saved.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); }
    finally { setSaving(false); }
  };

  const addMed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!med.drug_name.trim()) return;
    setMedBusy(true);
    try {
      await apiFetch('/api/me/medications', { method: 'POST', body: JSON.stringify(med) });
      setMed({ drug_name: '', dose: '', frequency: '' });
      const p = await apiFetch<Profile>('/api/me/profile'); setProfile(p); setForm((f) => (f ? { ...f, medications: p.medications } : f));
    } catch (err) { pushToast('error', err instanceof Error ? err.message : 'Could not add medicine.'); }
    finally { setMedBusy(false); }
  };
  const toggleMed = async (id: string, status: string) => {
    try {
      await apiFetch(`/api/me/medications/${id}`, { method: 'PATCH', body: JSON.stringify({ status: status === 'active' ? 'stopped' : 'active' }) });
      const p = await apiFetch<Profile>('/api/me/profile'); setProfile(p); setForm((f) => (f ? { ...f, medications: p.medications } : f));
    } catch (err) { pushToast('error', err instanceof Error ? err.message : 'Could not update medicine.'); }
  };
  const delMed = async (id: string) => {
    if (!window.confirm('Remove this medicine from your profile?')) return;
    try {
      await apiFetch(`/api/me/medications/${id}`, { method: 'DELETE' });
      const p = await apiFetch<Profile>('/api/me/profile'); setProfile(p); setForm((f) => (f ? { ...f, medications: p.medications } : f));
    } catch (err) { pushToast('error', err instanceof Error ? err.message : 'Could not remove medicine.'); }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#102447]">Health profile</h1>
        <p className="text-sm text-slate-600 mt-1">This is what you can choose to share through QR access. Keep it accurate and short.</p>
      </div>

      <form onSubmit={save} className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={labelCls} htmlFor="p-name">Full name</label>
            <input id="p-name" className={inputCls} value={form.full_name} onChange={(e) => set('full_name', e.target.value)} required minLength={2} maxLength={120} /></div>
          <div><label className={labelCls} htmlFor="p-hid">Health ID</label>
            <input id="p-hid" className={`${inputCls} bg-slate-50 font-mono`} value={profile.health_id ?? ''} readOnly /></div>
          <div><label className={labelCls} htmlFor="p-dob">Date of birth</label>
            <input id="p-dob" type="date" className={inputCls} value={form.date_of_birth} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set('date_of_birth', e.target.value)} required /></div>
          <div><label className={labelCls} htmlFor="p-gender">Gender</label>
            <select id="p-gender" className={inputCls} value={form.gender} onChange={(e) => set('gender', e.target.value)}>
              {['Female', 'Male', 'Other', 'Prefer not to say'].concat(['Female', 'Male', 'Other', 'Prefer not to say'].includes(form.gender) ? [] : [form.gender]).map((g) => <option key={g}>{g}</option>)}
            </select></div>
          <div><label className={labelCls} htmlFor="p-blood">Blood group</label>
            <select id="p-blood" className={inputCls} value={form.blood_group} onChange={(e) => set('blood_group', e.target.value)}>
              {BLOOD.map((b) => <option key={b}>{b}</option>)}
            </select></div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={labelCls} htmlFor="p-ecn">Emergency contact name</label>
            <input id="p-ecn" className={inputCls} value={form.emergency_contact_name} onChange={(e) => set('emergency_contact_name', e.target.value)} maxLength={120} /></div>
          <div><label className={labelCls} htmlFor="p-ecp">Emergency contact phone</label>
            <input id="p-ecp" type="tel" className={inputCls} value={form.emergency_contact_phone} onChange={(e) => set('emergency_contact_phone', e.target.value)} maxLength={25} /></div>
        </div>

        <TagInput label="Allergies" hint="For example: Penicillin" values={form.allergies} onChange={(v) => set('allergies', v)} />
        <TagInput label="Existing conditions" hint="For example: Asthma" values={form.conditions} onChange={(v) => set('conditions', v)} />

        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-[#1769E8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1257C4] disabled:opacity-60">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />} Save profile
          </button>
        </div>
      </form>

      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[#102447]">Current medicines</h2>
        <p className="text-xs text-slate-500 mt-1">Only medicines marked active are shared when you choose to share medications.</p>
        <form onSubmit={addMed} className="mt-4 grid gap-2 sm:grid-cols-[2fr_1fr_2fr_auto]">
          <input aria-label="Medicine name" className={inputCls} placeholder="Medicine name" value={med.drug_name} onChange={(e) => setMed({ ...med, drug_name: e.target.value })} maxLength={120} />
          <input aria-label="Dose" className={inputCls} placeholder="Dose" value={med.dose} onChange={(e) => setMed({ ...med, dose: e.target.value })} maxLength={60} />
          <input aria-label="How often" className={inputCls} placeholder="How often" value={med.frequency} onChange={(e) => setMed({ ...med, frequency: e.target.value })} maxLength={120} />
          <button type="submit" disabled={medBusy || !med.drug_name.trim()} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#102447] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Plus className="w-4 h-4" /> Add</button>
        </form>
        {profile.medications.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No medicines added yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {profile.medications.map((m) => (
              <li key={m.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className={`text-sm font-medium ${m.status === 'active' ? 'text-[#102447]' : 'text-slate-400 line-through'}`}>{m.drug_name}{m.dose ? `, ${m.dose}` : ''}</p>
                  {m.frequency && <p className="text-xs text-slate-500">{m.frequency}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => toggleMed(m.id, m.status)} className="text-xs font-medium text-[#1769E8] hover:underline">{m.status === 'active' ? 'Mark stopped' : 'Mark active'}</button>
                  <button onClick={() => delMed(m.id)} aria-label={`Remove ${m.drug_name}`} className="p-1.5 text-slate-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
