import React, { useEffect, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';

type Meta = { document: { title: string; category: string; document_date: string; mime_type: string; facility_name: string }; expires_at: string; views_left: number };

/** Public viewer for a share link. The secret lives in the URL fragment, so it is never sent to the server in a page request or logged. */
export const SharedViewerPage: React.FC = () => {
  const secret = window.location.hash.replace(/^#/, '');
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needPass, setNeedPass] = useState(false);
  const [pass, setPass] = useState('');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const headers = (): Record<string, string> => ({ 'X-Share-Token': secret, ...(pass ? { 'X-Share-Passcode': pass } : {}) });

  const loadMeta = async () => {
    setError(null);
    const r = await fetch('/api/shared/meta', { headers: headers() });
    const b = await r.json().catch(() => ({}));
    if (r.ok) { setMeta(b); setNeedPass(false); }
    else if (b.passcode_required) { setNeedPass(true); if (pass) setError('That passcode is not correct.'); }
    else setError(b.error || 'This link is not valid.');
  };
  useEffect(() => { if (!secret) setError('This link is not valid.'); else loadMeta(); }, []);
  useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);

  const open = async () => {
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/shared/content', { headers: headers() });
      if (!r.ok) { const b = await r.json().catch(() => ({})); throw new Error(b.error || 'Could not open the document.'); }
      setBlobUrl(URL.createObjectURL(await r.blob()));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not open the document.'); }
    finally { setBusy(false); }
  };

  const isImg = meta?.document.mime_type.startsWith('image/');
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 px-5 py-3 flex items-center gap-3"><BrandLogo /><span className="text-xs text-slate-500">Shared document</span></header>
      <main className="max-w-5xl mx-auto p-5 space-y-4">
        {error && <div role="alert" className="border border-rose-200 bg-rose-50 text-rose-800 text-sm rounded-lg p-3">{error}</div>}
        {needPass && (
          <form onSubmit={(e) => { e.preventDefault(); loadMeta(); }} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <p className="text-sm text-slate-700">This link needs a passcode. The sender gave it to you separately.</p>
            <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm" autoFocus />
            <button className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-semibold">Continue</button>
          </form>
        )}
        {meta && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h1 className="text-lg font-bold text-slate-900">{meta.document.title}</h1>
            <p className="text-xs text-slate-500">{meta.document.facility_name} · {meta.document.document_date} · link valid until {new Date(meta.expires_at).toLocaleString()} · {meta.views_left} open(s) left</p>
            {!blobUrl && <button onClick={open} disabled={busy} className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-semibold disabled:opacity-60">{busy ? 'Opening…' : 'Open document'}</button>}
            <p className="text-[11px] text-slate-500">Opening counts as one view and is recorded in the patient's access history.</p>
            {blobUrl && (isImg
              ? <img src={blobUrl} alt={meta.document.title} className="max-w-full border border-slate-200 rounded" />
              : <iframe src={blobUrl} title={meta.document.title} className="w-full h-[70vh] border border-slate-200 rounded" />)}
            {blobUrl && <a href={blobUrl} download={meta.document.title} className="inline-block text-xs text-teal-800 underline">Download a copy</a>}
          </div>
        )}
      </main>
    </div>
  );
};
