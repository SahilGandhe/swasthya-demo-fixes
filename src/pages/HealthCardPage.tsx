import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Link2, Loader2, Printer, QrCode } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { BrandLogo } from '../components/BrandLogo';
import { fmtDate, initials, type Profile } from '../lib/profile';

interface Created { qr_data_url: string; expires_at: string; url?: string }

export const HealthCardPage: React.FC = () => {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [qr, setQr] = useState<Created | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try { setProfile(await apiFetch<Profile>('/api/me/profile')); } catch (e) { setError(e instanceof Error ? e.message : 'Could not load your card.'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const generate = async () => {
    setBusy(true); setError(null);
    try {
      const c = await apiFetch<Created>('/api/sharing', {
        method: 'POST',
        body: JSON.stringify({
          label: 'Health card', purpose: 'Emergency card shown by the patient',
          scopes: ['identity', 'emergency_contact', 'blood_group', 'allergies'],
          expires_in_minutes: 43200, consent: true,
        }),
      });
      setQr(c); setCopied(false); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create the card QR.'); }
    finally { setBusy(false); }
  };

  const download = () => {
    if (!profile) return;
    const W = 1011, H = 639;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d')!;
    g.fillStyle = '#123047'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#7CCBD3'; g.font = 'bold 40px sans-serif'; g.fillText('SWASTHYA', 48, 78);
    g.fillStyle = '#BFE7EA'; g.font = '24px sans-serif'; g.fillText('Digital Health Card', 48, 112);
    g.fillStyle = '#fff'; g.font = 'bold 46px sans-serif'; g.fillText(profile.full_name.slice(0, 26), 48, 290);
    g.font = '600 36px monospace'; g.fillStyle = '#7CCBD3'; g.fillText(profile.health_id ?? '', 48, 350);
    g.fillStyle = '#BFE7EA'; g.font = '24px sans-serif';
    g.fillText(`Created ${fmtDate(profile.health_id_issued_at)}`, 48, 560);
    g.fillText(profile.active_sharing_sessions > 0 ? 'QR sharing: active' : 'QR sharing: off', 48, 595);
    const finish = (img?: HTMLImageElement) => {
      if (img) { g.fillStyle = '#fff'; g.fillRect(660, 180, 300, 300); g.drawImage(img, 670, 190, 280, 280); }
      const a = document.createElement('a'); a.download = `swasthya-health-card-${profile.health_id}.png`; a.href = c.toDataURL('image/png'); a.click();
    };
    if (qr) { const img = new Image(); img.onload = () => finish(img); img.src = qr.qr_data_url; } else finish();
  };

  if (error && !profile) return <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>;
  if (!profile) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading your card</div>;

  const sharing = profile.active_sharing_sessions > 0;
  return (
    <div className="max-w-3xl space-y-6">
      <div className="no-print">
        <h1 className="text-xl font-bold text-[#123047]">Digital Health Card</h1>
        <p className="text-sm text-slate-600 mt-1">Your Health ID and a QR code. The QR holds only a random link, never your health data.</p>
      </div>

      <div ref={cardRef} className="rounded-2xl bg-[#123047] text-white p-6 sm:p-8 shadow-lg max-w-[560px] aspect-auto sm:aspect-[1.586/1] flex flex-col justify-between gap-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <BrandLogo variant="light" size="md" />
            <p className="mt-1 text-xs text-slate-300">Digital Health Card</p>
          </div>
          <div className="h-12 w-12 shrink-0 rounded-full bg-[#087F8C] flex items-center justify-center text-lg font-semibold" aria-hidden="true">{initials(profile.full_name)}</div>
        </div>
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-lg sm:text-xl font-bold break-words">{profile.full_name}</p>
            <p className="mt-1 font-mono text-base sm:text-lg text-teal-300 tracking-wide">{profile.health_id}</p>
            <p className="mt-3 text-xs text-slate-300">Created {fmtDate(profile.health_id_issued_at)}</p>
            <p className="text-xs text-slate-300">QR sharing: {sharing ? 'active' : 'off'}</p>
          </div>
          <div className="h-28 w-28 shrink-0 rounded-lg bg-white p-1.5 flex items-center justify-center">
            {qr ? <img src={qr.qr_data_url} alt="QR code for your health card" className="h-full w-full" /> : <QrCode className="w-10 h-10 text-slate-300" aria-hidden="true" />}
          </div>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-red-700 no-print">{error}</p>}
      <div className="flex flex-wrap gap-3 no-print">
        <button onClick={generate} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-[#087F8C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#06636D] disabled:opacity-60">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />} {qr ? 'Make a new card QR' : 'Create card QR'}
        </button>
        <button onClick={download} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#123047] hover:bg-slate-50"><Download className="w-4 h-4" /> Download</button>
        {qr?.url && <button onClick={() => { navigator.clipboard?.writeText(qr.url!).then(() => setCopied(true)).catch(() => setError('Could not copy the link.')); }} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#123047] hover:bg-slate-50"><Link2 className="w-4 h-4" /> {copied ? 'Link copied' : 'Copy share link'}</button>}
        <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[#123047] hover:bg-slate-50"><Printer className="w-4 h-4" /> Print</button>
      </div>
      <p className="text-xs text-slate-500 no-print">
        The card QR opens your name, Health ID, date of birth, emergency contact, blood group and allergies, for 30 days. You can revoke it any time from Share records. For security the QR is shown only when you create it, so make a new one if you need it again.
      </p>
    </div>
  );
};
