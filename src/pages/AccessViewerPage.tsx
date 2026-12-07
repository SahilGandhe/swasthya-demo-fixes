import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, FileText, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';

interface Doc { id: string; title: string; category: string; document_date: string }
interface Payload {
  session: { label: string; purpose: string; expires_at: string; scopes: string[] };
  notice: string; accessed_at: string;
  patient: { full_name: string; health_id?: string; date_of_birth?: string; gender?: string };
  blood_group?: string; emergency_contact?: { name: string | null; phone: string | null };
  allergies?: string[]; conditions?: string[]; medications?: Array<{ drug_name: string; dose: string; frequency: string }>; documents?: Doc[];
}
type Stage = 'confirm' | 'loading' | 'pin' | 'view' | 'blocked';

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="py-3 border-b border-slate-100 last:border-0 sm:grid sm:grid-cols-3 sm:gap-4">
    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
    <dd className="mt-1 sm:mt-0 sm:col-span-2 text-sm text-[#102447]">{children}</dd>
  </div>
);
const List: React.FC<{ items?: string[] }> = ({ items }) => (items && items.length ? <ul className="list-disc ps-5 space-y-0.5">{items.map((i, n) => <li key={n}>{i}</li>)}</ul> : <span className="text-slate-500">None recorded</span>);

/** Public viewer. No account. The token never goes in a query string or a request URL; it is posted in the body. */
export const AccessViewerPage: React.FC = () => {
  const { token = '' } = useParams();
  const [stage, setStage] = useState<Stage>('confirm');
  const [pin, setPin] = useState('');
  const [data, setData] = useState<Payload | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [docUrl, setDocUrl] = useState<{ id: string; url: string; mime: string } | null>(null);
  const [docBusy, setDocBusy] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Shared health information';
    const meta = document.createElement('meta');
    meta.name = 'referrer'; meta.content = 'no-referrer';
    const robots = document.createElement('meta');
    robots.name = 'robots'; robots.content = 'noindex,nofollow';
    document.head.append(meta, robots);
    return () => { meta.remove(); robots.remove(); };
  }, []);
  useEffect(() => () => { if (docUrl) URL.revokeObjectURL(docUrl.url); }, [docUrl]);

  const open = async (withPin?: string) => {
    setStage('loading'); setMsg(null);
    try {
      const r = await fetch('/api/access/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, pin: withPin || undefined }), cache: 'no-store' });
      const b = await r.json().catch(() => ({}));
      if (r.ok) { setData(b); setStage('view'); return; }
      if (b.code === 'pin_required' || b.code === 'pin_wrong') { setMsg(b.code === 'pin_wrong' ? b.error : null); setStage('pin'); return; }
      setMsg(b.error || 'This sharing link is not valid.'); setStage('blocked');
    } catch { setMsg('Could not reach the server. Check your connection and try again.'); setStage('blocked'); }
  };

  const openDoc = async (id: string) => {
    setDocBusy(id); setMsg(null);
    try {
      const r = await fetch('/api/access/document', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, pin: pin || undefined, document_id: id }), cache: 'no-store' });
      if (!r.ok) { const b = await r.json().catch(() => ({})); throw new Error(b.error || 'Could not open the document.'); }
      const mime = r.headers.get('content-type') || '';
      setDocUrl({ id, url: URL.createObjectURL(await r.blob()), mime });
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not open the document.'); } finally { setDocBusy(null); }
  };

  return (
    <div className="min-h-screen bg-[#F5F8FE]">
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
        <BrandLogo />
        <span className="text-xs text-slate-500 hidden sm:inline">Shared with the patient's permission</span>
      </header>
      <main className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
        {(stage === 'confirm' || stage === 'loading') && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3"><ShieldCheck className="w-6 h-6 text-[#1769E8]" aria-hidden /><h1 className="text-lg font-bold text-[#102447]">Confidential health information</h1></div>
            <p className="text-sm text-slate-700">A patient has chosen to share part of their health information with you. By continuing you agree to use it only for their care, and not to copy, forward or publish it.</p>
            <p className="text-sm text-slate-700">Your visit is recorded in the patient's access history.</p>
            <button onClick={() => open()} disabled={stage === 'loading'} className="w-full sm:w-auto px-5 py-2.5 bg-[#1769E8] text-white rounded-lg text-sm font-semibold hover:bg-[#1257C4] disabled:opacity-60 inline-flex items-center justify-center gap-2">
              {stage === 'loading' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} I understand, view information
            </button>
          </section>
        )}

        {stage === 'pin' && (
          <form onSubmit={(e) => { e.preventDefault(); open(pin); }} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2"><Lock className="w-5 h-5 text-[#1769E8]" aria-hidden /><h1 className="text-lg font-bold text-[#102447]">Enter the PIN</h1></div>
            <p className="text-sm text-slate-700">The patient protected this link with a PIN. They should have given it to you separately.</p>
            <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" autoComplete="off" autoFocus aria-label="PIN" className="w-full px-3 py-2 border border-slate-300 rounded-lg text-lg tracking-widest" />
            {msg && <div role="alert" className="text-sm text-rose-800">{msg}</div>}
            <button disabled={pin.length < 4} className="px-5 py-2.5 bg-[#1769E8] text-white rounded-lg text-sm font-semibold disabled:opacity-60">Continue</button>
          </form>
        )}

        {stage === 'blocked' && (
          <section role="alert" className="bg-white border border-slate-200 rounded-xl p-6 space-y-2">
            <div className="flex items-center gap-2"><AlertTriangle className="w-5 h-5 text-amber-600" aria-hidden /><h1 className="text-lg font-bold text-[#102447]">No information available</h1></div>
            <p className="text-sm text-slate-700">{msg}</p>
          </section>
        )}

        {stage === 'view' && data && (
          <>
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Patient</p>
              <h1 className="text-2xl font-bold text-[#102447]">{data.patient.full_name}</h1>
              <p className="text-xs text-slate-500 mt-1">
                {data.session.label}{data.session.purpose ? ` · ${data.session.purpose}` : ''} · access ends {new Date(data.session.expires_at).toLocaleString()}
              </p>
            </section>
            <section className="bg-white border border-slate-200 rounded-xl px-5">
              <dl>
                {data.patient.health_id && <Row label="Swasthya Health ID"><span className="font-mono">{data.patient.health_id}</span></Row>}
                {data.patient.date_of_birth && <Row label="Date of birth">{data.patient.date_of_birth}</Row>}
                {data.patient.gender && <Row label="Gender">{data.patient.gender}</Row>}
                {data.blood_group !== undefined && <Row label="Blood group">{data.blood_group}</Row>}
                {data.emergency_contact && <Row label="Emergency contact">{data.emergency_contact.name || 'Not recorded'}{data.emergency_contact.phone && <> · <a href={`tel:${data.emergency_contact.phone}`} className="text-[#1769E8] underline">{data.emergency_contact.phone}</a></>}</Row>}
                {data.allergies && <Row label="Allergies"><List items={data.allergies} /></Row>}
                {data.conditions && <Row label="Existing conditions"><List items={data.conditions} /></Row>}
                {data.medications && <Row label="Current medications">{data.medications.length ? <ul className="space-y-1">{data.medications.map((m, i) => <li key={i}>{m.drug_name} · {m.dose} · {m.frequency}</li>)}</ul> : <span className="text-slate-500">None recorded</span>}</Row>}
                {data.documents && (
                  <Row label="Documents">
                    <ul className="space-y-2">
                      {data.documents.map((d) => (
                        <li key={d.id} className="flex items-center justify-between gap-3">
                          <span className="min-w-0 truncate"><FileText className="inline w-4 h-4 me-1 text-slate-500" aria-hidden />{d.title} <span className="text-xs text-slate-500">· {d.document_date}</span></span>
                          <button onClick={() => openDoc(d.id)} disabled={docBusy === d.id} className="shrink-0 px-3 py-1 border border-slate-300 rounded-lg text-xs font-semibold hover:border-[#1769E8] disabled:opacity-60">{docBusy === d.id ? 'Opening…' : 'View'}</button>
                        </li>
                      ))}
                    </ul>
                  </Row>
                )}
              </dl>
            </section>
            {msg && <div role="alert" className="border border-rose-200 bg-rose-50 text-rose-800 text-sm rounded-lg p-3">{msg}</div>}
            {docUrl && (
              <section className="bg-white border border-slate-200 rounded-xl p-3">
                {docUrl.mime.startsWith('image/') ? <img src={docUrl.url} alt="Shared document" className="max-w-full rounded" /> : <iframe src={docUrl.url} title="Shared document" className="w-full h-[70vh] rounded" />}
              </section>
            )}
            <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg p-3">{data.notice} Viewed {new Date(data.accessed_at).toLocaleString()}.</p>
          </>
        )}
      </main>
    </div>
  );
};
