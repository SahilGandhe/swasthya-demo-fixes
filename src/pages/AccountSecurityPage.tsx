import React, { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, Smartphone, LogOut, Download, Trash2, Bell, MonitorSmartphone } from 'lucide-react';
import QRCode from 'qrcode';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';

interface Sec { mfa_enabled: boolean; password_changed_at: string | null; is_patient: boolean }
interface Prefs { onboarding_email: boolean; login_alerts: boolean; security_alerts: boolean; product_updates: boolean }
interface SignIn { at: string; device: string; browser: string; first_time: boolean }

/** Notification switches and the recent sign-in list: what mail SWASTHYA sends and from where it was opened. */
const NotificationsCard: React.FC = () => {
  const { pushToast } = useAuthStore();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [signIns, setSignIns] = useState<SignIn[]>([]);
  useEffect(() => {
    apiFetch<Prefs>('/api/notifications/prefs').then(setPrefs).catch(() => {});
    apiFetch<{ sign_ins: SignIn[] }>('/api/notifications/sign-ins').then((r) => setSignIns(r.sign_ins)).catch(() => {});
  }, []);
  const save = async (next: Partial<Prefs>) => {
    if (!prefs) return;
    const merged = { ...prefs, ...next };
    setPrefs(merged);
    try {
      const saved = await apiFetch<Prefs>('/api/notifications/prefs', { method: 'PUT', body: JSON.stringify(merged) });
      setPrefs(saved);
      pushToast('success', 'Notification settings saved.');
    } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not save.'); }
  };
  const rows: Array<[keyof Prefs, string, string, boolean]> = [
    ['onboarding_email', 'Registration and account emails', 'Your welcome message, Health ID and registration document.', true],
    ['login_alerts', 'New device sign-in alerts', 'One email the first time an account is opened from a device we have not seen.', true],
    ['product_updates', 'Product updates', 'Occasional news about SWASTHYA. Off unless you turn it on.', false],
  ];
  return (
    <section className={card}>
      <h2 className="text-sm font-semibold flex items-center gap-2"><Bell className="w-4 h-4 text-teal-700" />Email notifications</h2>
      {!prefs ? <p className="text-xs text-slate-500">Loading</p> : (
        <div className="space-y-3">
          {rows.map(([key, label, hint, locked]) => (
            <div key={key} className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="text-xs font-semibold text-slate-800">{label}</p><p className="text-[11px] text-slate-500">{hint}</p></div>
              <button
                role="switch"
                aria-checked={prefs[key]}
                aria-label={label}
                disabled={locked}
                onClick={() => save({ [key]: !prefs[key] } as Partial<Prefs>)}
                className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition disabled:opacity-50 ${prefs[key] ? 'bg-teal-700' : 'bg-slate-300'}`}
              >
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${prefs[key] ? 'left-[18px]' : 'left-0.5'}`} />
              </button>
            </div>
          ))}
          <p className="text-[11px] text-slate-500">Security emails about a password change or a new device are always sent, because they are the only warning you get.</p>
        </div>
      )}
      <div className="border-t border-slate-100 pt-3 space-y-1.5">
        <h3 className="text-xs font-semibold flex items-center gap-2 text-slate-800"><MonitorSmartphone className="w-4 h-4 text-teal-700" />Recent sign-ins</h3>
        {signIns.length === 0 && <p className="text-[11px] text-slate-500">No sign-ins recorded yet.</p>}
        {signIns.slice(0, 5).map((s, i) => (
          <p key={`${s.at}-${i}`} className="text-[11px] text-slate-600">
            {s.device} · {s.browser} · {new Date(s.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
            {s.first_time && <span className="ml-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">first time</span>}
          </p>
        ))}
      </div>
    </section>
  );
};
const card = 'bg-white border border-slate-200 rounded-xl p-5 space-y-3';
const input = 'w-full px-3 py-2 border border-slate-200 rounded-lg text-sm';
const btn = 'px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800 disabled:opacity-60';

export const AccountSecurityPage: React.FC = () => {
  const { pushToast, logout } = useAuthStore();
  const [sec, setSec] = useState<Sec | null>(null);
  const [cur, setCur] = useState(''); const [next, setNext] = useState('');
  const [setup, setSetup] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [code, setCode] = useState(''); const [pw, setPw] = useState('');
  const [qrImg, setQrImg] = useState('');
  const [delPw, setDelPw] = useState(''); const [confirmDel, setConfirmDel] = useState(false); const [delBusy, setDelBusy] = useState(false);
  useEffect(() => { if (setup) QRCode.toDataURL(setup.otpauth_uri, { width: 192, margin: 1 }).then(setQrImg); else setQrImg(''); }, [setup]);

  const load = () => apiFetch<Sec>('/api/auth/security').then(setSec).catch((e) => pushToast('error', e.message));
  useEffect(() => { load(); }, []);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); pushToast('success', ok); await load(); } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Something went wrong.'); }
  };
  const post = (u: string, body?: unknown) => apiFetch(u, { method: 'POST', body: JSON.stringify(body ?? {}) });

  if (!sec) return <div className="h-40 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  return (
    <div className="space-y-5 w-full">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Account security</h1>
        <p className="text-xs text-slate-500 mt-0.5">Password, sign-in codes and devices.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
      <section className={card}>
        <h2 className="text-sm font-semibold flex items-center gap-2"><KeyRound className="w-4 h-4 text-teal-700" />Change password</h2>
        <input type="password" autoComplete="current-password" placeholder="Current password" value={cur} onChange={(e) => setCur(e.target.value)} className={input} />
        <input type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={next} onChange={(e) => setNext(e.target.value)} className={input} />
        <button className={btn} onClick={() => run(async () => { await post('/api/auth/change-password', { current_password: cur, new_password: next }); setCur(''); setNext(''); }, 'Password changed. Other devices were signed out.')}>Change password</button>
      </section>

      <section className={card}>
        <h2 className="text-sm font-semibold flex items-center gap-2"><Smartphone className="w-4 h-4 text-teal-700" />Two-step sign-in (authenticator app)</h2>
        {sec.mfa_enabled ? (
          <>
            <p className="text-xs text-emerald-800">On. Signing in needs a 6-digit code from your authenticator app.</p>
            <input type="password" placeholder="Your password" value={pw} onChange={(e) => setPw(e.target.value)} className={input} />
            <input inputMode="numeric" maxLength={6} placeholder="Current 6-digit code" value={code} onChange={(e) => setCode(e.target.value)} className={input} />
            <button className={btn} onClick={() => run(async () => { await post('/api/auth/mfa/disable', { password: pw, code }); setPw(''); setCode(''); }, 'Two-step sign-in turned off.')}>Turn off</button>
          </>
        ) : setup ? (
          <>
            <p className="text-xs text-slate-600">Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, Aegis), then enter the 6-digit code.</p>
            <div className="bg-white p-2 inline-block border border-slate-200 rounded">{qrImg && <img src={qrImg} alt="Authenticator QR code" width={160} height={160} />}</div>
            <p className="text-[11px] text-slate-500">Or type this key: <span className="font-mono">{setup.secret}</span></p>
            <input inputMode="numeric" maxLength={6} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} className={input} />
            <button className={btn} onClick={() => run(async () => { await post('/api/auth/mfa/enable', { code }); setSetup(null); setCode(''); }, 'Two-step sign-in is on.')}>Confirm and turn on</button>
          </>
        ) : (
          <>
            <p className="text-xs text-slate-600">Off. Adds a code from your phone to every sign-in. There are no recovery codes yet, so keep your authenticator app safe.</p>
            <button className={btn} onClick={async () => { try { setSetup(await post('/api/auth/mfa/setup') as { secret: string; otpauth_uri: string }); } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Failed'); } }}>Set up</button>
          </>
        )}
      </section>

      <section className={card}>
        <h2 className="text-sm font-semibold flex items-center gap-2"><LogOut className="w-4 h-4 text-teal-700" />Devices</h2>
        <p className="text-xs text-slate-600">Sign out of every browser and phone, including this one. Use it if you lost a device.</p>
        <button className="px-4 py-2 border border-rose-200 text-rose-700 rounded-lg text-xs" onClick={async () => { try { await post('/api/auth/logout-all'); logout(); } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Failed'); } }}>Sign out everywhere</button>
      </section>

      <NotificationsCard />

      {sec.is_patient && (
        <section className={`${card} xl:col-span-2`}>
          <h2 className="text-sm font-semibold flex items-center gap-2"><Download className="w-4 h-4 text-teal-700" />Your data</h2>
          <p className="text-xs text-slate-600">Download your profile, medicines, document list, sharing sessions and access history as one file. Your uploaded files are not inside it, so download them from My Records first if you want to keep them.</p>
          <button className={btn} onClick={async () => {
            try {
              const res = await fetch('/api/me/export', { credentials: 'same-origin', headers: { 'X-Requested-With': 'swasthya-web' } });
              if (!res.ok) throw new Error('Could not prepare your data.');
              const url = URL.createObjectURL(await res.blob());
              const a = document.createElement('a'); a.href = url; a.download = 'swasthya-my-data.json'; a.click(); URL.revokeObjectURL(url);
              pushToast('success', 'Your data was downloaded.');
            } catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not prepare your data.'); }
          }}>Download my data</button>

          <div className="border-t border-slate-100 pt-3 mt-1 space-y-2">
            <h3 className="text-sm font-semibold text-rose-800 flex items-center gap-2"><Trash2 className="w-4 h-4" />Delete my account</h3>
            <p className="text-xs text-slate-600">This happens right away and cannot be undone. Your documents are erased, your profile and medicines are deleted, every QR link stops working and you are signed out. A record that an account existed, without any health information, stays in the audit trail.</p>
            {!confirmDel ? (
              <button className="px-4 py-2 border border-rose-200 text-rose-700 rounded-lg text-xs" onClick={() => setConfirmDel(true)}>Delete my account</button>
            ) : (
              <div className="space-y-2 max-w-sm">
                <label htmlFor="del-pw" className="text-xs text-slate-700">Type your password to confirm</label>
                <input id="del-pw" type="password" autoComplete="current-password" value={delPw} onChange={(e) => setDelPw(e.target.value)} className={input} />
                <div className="flex gap-2">
                  <button disabled={!delPw || delBusy} className="px-4 py-2 bg-rose-700 text-white rounded-lg text-xs font-semibold hover:bg-rose-800 disabled:opacity-60" onClick={async () => {
                    setDelBusy(true);
                    try { await post('/api/me/delete-account', { password: delPw }); logout(); }
                    catch (e) { pushToast('error', e instanceof Error ? e.message : 'Could not delete the account.'); setDelBusy(false); }
                  }}>Delete everything</button>
                  <button className="px-4 py-2 border border-slate-200 rounded-lg text-xs" onClick={() => { setConfirmDel(false); setDelPw(''); }}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <p className="xl:col-span-2 text-[11px] text-slate-500 flex items-start gap-1.5"><ShieldCheck className="w-3.5 h-3.5 mt-0.5 shrink-0" />Your files are encrypted on our servers. SWASTHYA can read them while processing them for you (for example to show them to you), so this is not end-to-end encryption.</p>
      </div>
    </div>
  );
};
