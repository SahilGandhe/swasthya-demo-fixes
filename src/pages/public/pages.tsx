import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, CreditCard, FileLock2, KeyRound, QrCode, ScrollText, ShieldCheck, Timer, UserRoundCheck } from 'lucide-react';

const Section: React.FC<{ title?: string; children: React.ReactNode; tone?: 'white' | 'tint' }> = ({ title, children, tone = 'white' }) => (
  <section className={tone === 'tint' ? 'bg-[#E9F5F7]' : 'bg-white'}>
    <div className="mx-auto max-w-6xl px-5 py-12 sm:py-16">{title && <h2 className="text-2xl font-bold text-[#123047] mb-6">{title}</h2>}{children}</div>
  </section>
);
const PageHead: React.FC<{ title: string; lead: string }> = ({ title, lead }) => (
  <div className="bg-[#E9F5F7] border-b border-slate-200"><div className="mx-auto max-w-6xl px-5 py-12 sm:py-16"><h1 className="text-3xl sm:text-4xl font-bold text-[#123047]">{title}</h1><p className="mt-3 max-w-2xl text-base text-slate-600">{lead}</p></div></div>
);
const Cta: React.FC = () => (
  <div className="mt-8 flex flex-wrap gap-3">
    <Link to="/login?tab=register" className="rounded-lg bg-[#087F8C] px-5 py-3 text-sm font-semibold text-white hover:bg-[#066b76]">Create your Health ID</Link>
    <Link to="/login" className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#123047] hover:bg-slate-50">Try the demo</Link>
  </div>
);
const Card: React.FC<{ icon: React.ComponentType<{ className?: string }>; title: string; text: string }> = ({ icon: Icon, title, text }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-1 hover:shadow-lg">
    <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#E6F9F6] text-[#087F8C]"><Icon className="w-5 h-5" /></span>
    <h3 className="mt-3 text-base font-semibold text-[#123047]">{title}</h3>
    <p className="mt-1 text-sm text-slate-600">{text}</p>
  </div>
);
const Steps: React.FC<{ items: Array<[string, string]> }> = ({ items }) => (
  <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    {items.map(([t, d], i) => (
      <li key={t} className="rounded-xl border border-slate-200 bg-white p-5">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#123047] text-sm font-semibold text-white">{i + 1}</span>
        <h3 className="mt-3 text-base font-semibold text-[#123047]">{t}</h3><p className="mt-1 text-sm text-slate-600">{d}</p>
      </li>
    ))}
  </ol>
);

const STEPS: Array<[string, string]> = [
  ['Create your account', 'Sign up with your name, email and a password. You get a Health ID right away.'],
  ['Add your records', 'Upload reports and prescriptions. They are encrypted when stored.'],
  ['Create a QR session', 'Choose what to share, for how long, and add an optional PIN.'],
  ['Show the QR', 'The other person scans it and sees only what you chose. You can revoke it any time.'],
];

export const HomePage: React.FC = () => (
  <>
    <div className="relative overflow-hidden bg-gradient-to-b from-[#E9F5F7] to-[#F5FAFB]">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#087F8C]/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -left-24 bottom-0 h-64 w-64 rounded-full bg-[#2DD4BF]/15 blur-3xl" />
      <div className="relative mx-auto max-w-6xl px-5 py-14 sm:py-20 grid gap-10 lg:grid-cols-2 items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#087F8C]/20 bg-white px-3 py-1 text-xs font-semibold text-[#087F8C]"><ShieldCheck className="h-3.5 w-3.5" /> You choose who sees what</span>
          <h1 className="mt-4 text-3xl sm:text-5xl font-bold leading-tight text-[#123047]">Your health records. Shared only when you say so.</h1>
          <p className="mt-4 text-base sm:text-lg text-slate-600 max-w-xl">SWASTHYA keeps your records in one place and gives you a Health ID with a QR code. When someone needs to see something, you create a short-lived QR session with exactly what you want to show.</p>
          <Cta />
        </div>
        <div className="rounded-3xl bg-gradient-to-br from-[#123047] via-[#0d4a5c] to-[#087F8C] p-6 text-white shadow-2xl ring-1 ring-white/10 lg:-rotate-2 transition-transform hover:rotate-0 max-w-md w-full justify-self-center lg:justify-self-end">
          <p className="text-xs text-slate-300">Example card (not a real person)</p>
          <p className="mt-6 text-xl font-bold">Example Name</p>
          <p className="mt-1 font-mono text-teal-300">SW-XXXX-XXXX</p>
          <div className="mt-6 flex items-end justify-between">
            <div className="text-xs text-slate-300"><p>QR sharing: active</p><p>Expires in 1 hour</p></div>
            <div className="h-24 w-24 rounded-lg bg-white flex items-center justify-center"><QrCode className="w-12 h-12 text-slate-400" /></div>
          </div>
        </div>
      </div>
    </div>
    <Section title="What you get">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card icon={CreditCard} title="A Digital Health ID" text="A permanent Health ID and a card you can download or print." />
        <Card icon={FileLock2} title="Encrypted records" text="Your documents are encrypted at rest and only you can open them." />
        <Card icon={QrCode} title="QR sharing" text="Share chosen details with a QR that expires and can be revoked." />
        <Card icon={ScrollText} title="An access history" text="See every time a link was opened, or blocked." />
      </div>
    </Section>
    <Section title="How it works" tone="tint"><Steps items={STEPS} /></Section>
    <Section title="You stay in control">
      <ul className="grid gap-3 sm:grid-cols-2 text-sm text-slate-700">
        {['Nobody sees anything until you create a session.', 'The QR holds a random link, never your health data.', 'Every session has an expiry, from 5 minutes to 30 days.', 'Add a PIN so a stolen photo of the QR is not enough.', 'Revoke one session or all sessions in one tap.', 'No ads and no selling of your data.'].map((t) => (
          <li key={t} className="flex gap-2"><Check className="w-4 h-4 mt-0.5 shrink-0 text-[#087F8C]" />{t}</li>
        ))}
      </ul>
      <Cta />
    </Section>
  </>
);

export const HowItWorksPage: React.FC = () => (
  <>
    <PageHead title="How it works" lead="Four steps from sign-up to a secure share." />
    <Section><Steps items={STEPS} /><Cta /></Section>
  </>
);

export const HealthIdPage: React.FC = () => (
  <>
    <PageHead title="Digital Health ID" lead="A short ID that belongs to you, and a card that carries it." />
    <Section>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 text-sm text-slate-700">
          <p>When you register you get a Health ID in the form <span className="font-mono font-semibold">SW-XXXX-XXXX</span>. It stays the same for as long as your account exists.</p>
          <p>Your Digital Health Card shows your name, Health ID, the date it was created, your sharing status and a QR code. You can download it as an image or print it.</p>
          <p>Having a Health ID does not give anyone access to your records. Access only happens through a QR session you create.</p>
          <Cta />
        </div>
        <div className="grid gap-4">
          <Card icon={UserRoundCheck} title="One person, one ID" text="Your Health ID is tied to your account." />
          <Card icon={CreditCard} title="Download or print" text="Keep the card on your phone or in your wallet." />
        </div>
      </div>
    </Section>
  </>
);

export const QrAccessPage: React.FC = () => (
  <>
    <PageHead title="QR Health Access" lead="Share what you choose, for as long as you choose." />
    <Section>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card icon={ShieldCheck} title="You pick what to share" text="Identity, emergency contact, blood group, allergies, conditions, medicines, or selected documents." />
        <Card icon={Timer} title="It expires" text="Choose from 5 minutes to 30 days. After that the link stops working." />
        <Card icon={KeyRound} title="Optional PIN" text="Ask for a 4 to 8 digit PIN before anything is shown." />
        <Card icon={QrCode} title="Opaque QR" text="The QR holds a random token. Nothing about you is inside the code." />
        <Card icon={ScrollText} title="Access history" text="You see each open and each blocked attempt." />
        <Card icon={Check} title="Revoke any time" text="End one session, or all of them, immediately." />
      </div>
      <p className="mt-6 text-sm text-slate-600 max-w-2xl">The person scanning does not need an account. They see a read-only page with what you shared and nothing else.</p>
      <Cta />
    </Section>
  </>
);

export const PrivacySecurityPage: React.FC = () => (
  <>
    <PageHead title="Privacy & Security" lead="What we do to protect your information, and what we do not do." />
    <Section>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card icon={FileLock2} title="Encrypted storage" text="Documents are encrypted with AES-256-GCM before they are written to disk, each with its own key." />
        <Card icon={KeyRound} title="Protected sign-in" text="Passwords are hashed. Sessions use secure cookies. Optional two-step sign-in with an authenticator app." />
        <Card icon={QrCode} title="Hashed QR tokens" text="We store only a hash of each QR token, so a database leak cannot be used to open a link." />
        <Card icon={ScrollText} title="Audit trail" text="Account and sharing actions are recorded in a tamper-evident log." />
        <Card icon={ShieldCheck} title="Limits on abuse" text="Sign-in, uploads and viewer links are rate limited. Uploads are scanned." />
        <Card icon={UserRoundCheck} title="Admins can't read records" text="Administrators manage accounts and support. They do not see your medical content." />
      </div>
      <p className="mt-6 max-w-2xl text-sm text-slate-600">No system is perfectly secure. If you find a problem, please tell us on the <Link to="/contact" className="text-[#087F8C] font-semibold underline">contact page</Link>.</p>
    </Section>
  </>
);

export const AboutPage: React.FC = () => (
  <>
    <PageHead title="About SWASTHYA" lead="A simple way to keep your health information and decide who sees it." />
    <Section>
      <div className="max-w-2xl space-y-4 text-sm text-slate-700">
        <p>Health records are often scattered across paper files, photos and apps. When you need to show one to a new clinic, you either hand over everything or nothing.</p>
        <p>SWASTHYA is a personal health record with a Health ID and QR sharing. You keep your records in one place and share only what is needed, for a limited time, with a record of who looked.</p>
        <p>SWASTHYA is a project in active development. It is not a medical device and does not replace your doctor.</p>
        <Cta />
      </div>
    </Section>
  </>
);

export const ContactPage: React.FC = () => {
  const [f, setF] = useState({ name: '', email: '', message: '' });
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const cls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#087F8C]/40 focus:border-[#087F8C]';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setState('busy'); setErr(null);
    try {
      const r = await fetch('/api/public/contact', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'swasthya-web' }, body: JSON.stringify(f) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((b as { error?: string }).error || 'Could not send your message.');
      setState('sent');
    } catch (x) { setErr(x instanceof Error ? x.message : 'Could not send your message.'); setState('idle'); }
  };
  return (
    <>
      <PageHead title="Contact" lead="Questions, feedback or a security concern. Do not include medical details." />
      <Section>
        {state === 'sent' ? (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900 max-w-xl">Thanks. Your message was received.</p>
        ) : (
          <form onSubmit={submit} className="max-w-xl space-y-4">
            <div><label htmlFor="c-name" className="block text-xs font-semibold text-slate-600 mb-1">Name</label><input id="c-name" className={cls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={100} /></div>
            <div><label htmlFor="c-email" className="block text-xs font-semibold text-slate-600 mb-1">Email</label><input id="c-email" type="email" className={cls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required maxLength={200} /></div>
            <div><label htmlFor="c-msg" className="block text-xs font-semibold text-slate-600 mb-1">Message</label><textarea id="c-msg" rows={5} className={cls} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} required minLength={5} maxLength={3000} /></div>
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
            <button disabled={state === 'busy'} className="rounded-lg bg-[#087F8C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#066b76] disabled:opacity-60">{state === 'busy' ? 'Sending' : 'Send message'}</button>
          </form>
        )}
      </Section>
    </>
  );
};

const Prose: React.FC<{ title: string; lead: string; items: Array<[string, string]> }> = ({ title, lead, items }) => (
  <>
    <PageHead title={title} lead={lead} />
    <Section><div className="max-w-2xl space-y-6">{items.map(([h, t]) => <div key={h}><h2 className="text-lg font-semibold text-[#123047]">{h}</h2><p className="mt-1 text-sm text-slate-700">{t}</p></div>)}</div></Section>
  </>
);

export const PrivacyPolicyPage: React.FC = () => (
  <Prose title="Privacy policy" lead="This is a plain-language summary for the current version of SWASTHYA." items={[
    ['What we store', 'Your account details (name, phone, email), the profile you fill in, the documents you upload, and a record of sharing activity on your account.'],
    ['How we use it', 'Only to run your account and the sharing you ask for. We do not sell your data and we do not show ads.'],
    ['Who can see it', 'Only you, and anyone you give a QR session to, limited to what you chose. Administrators can manage accounts and support requests but cannot read your records.'],
    ['Your choices', 'You can edit your profile, delete records, revoke sharing at any time, and ask for your account to be deleted from the Help & Support page, or delete it yourself from Account Security.'],
    ['Cookies', 'We use one sign-in cookie that is needed to keep you logged in. We do not use advertising cookies.'],
    ['Changes', 'If this policy changes, the updated version will be posted on this page.'],
  ]} />
);

export const TermsPage: React.FC = () => (
  <Prose title="Terms of use" lead="Please read these before using SWASTHYA." items={[
    ['What SWASTHYA is', 'A personal health record tool. It stores what you upload and shares what you choose.'],
    ['Not medical advice', 'SWASTHYA does not give medical advice, diagnosis or treatment. It is not an emergency service. Check important information with a qualified professional.'],
    ['Your responsibilities', 'Keep your password and QR links private. Only upload records you have the right to hold. Share links only with people you trust.'],
    ['Accuracy', 'Information you add yourself is not verified by SWASTHYA.'],
    ['Availability', 'The service is under active development and may change or be unavailable at times.'],
  ]} />
);
