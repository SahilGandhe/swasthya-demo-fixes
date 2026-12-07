import React, { useState } from 'react';
import { HospitalArt } from '../../components/HospitalArt';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, Lock, Check, CircleDashed, CreditCard, FileLock2, FileSignature, KeyRound, QrCode, ScrollText, ShieldCheck, Timer, UserRoundCheck } from 'lucide-react';

const Section: React.FC<{ title?: string; children: React.ReactNode; tone?: 'white' | 'tint' }> = ({ title, children, tone = 'white' }) => (
  <section className={tone === 'tint' ? 'bg-[#EAF1FD]' : 'bg-white'}>
    <div className="mx-auto max-w-6xl px-5 py-12 sm:py-16">{title && <h2 className="text-2xl font-bold text-[#102447] mb-6">{title}</h2>}{children}</div>
  </section>
);
const PageHead: React.FC<{ title: string; lead: string }> = ({ title, lead }) => (
  <div className="bg-[#EAF1FD] border-b border-slate-200"><div className="mx-auto max-w-6xl px-5 py-12 sm:py-16"><h1 className="text-3xl sm:text-4xl font-bold text-[#102447]">{title}</h1><p className="mt-3 max-w-2xl text-base text-slate-600">{lead}</p></div></div>
);
const Cta: React.FC = () => (
  <div className="mt-8 flex flex-wrap gap-3">
    <Link to="/login?tab=register" className="rounded-lg bg-[#1769E8] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1257C4]">Create your Health ID</Link>
    <Link to="/login" className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#102447] hover:bg-slate-50">Try the demo</Link>
  </div>
);
const Card: React.FC<{ icon: React.ComponentType<{ className?: string }>; title: string; text: string }> = ({ icon: Icon, title, text }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#E8F0FD] text-[#1769E8]"><Icon className="w-5 h-5" /></span>
    <h3 className="mt-3 text-base font-semibold text-[#102447]">{title}</h3>
    <p className="mt-1 text-sm text-slate-600">{text}</p>
  </div>
);
const Steps: React.FC<{ items: Array<[string, string]> }> = ({ items }) => (
  <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    {items.map(([t, d], i) => (
      <li key={t} className="rounded-xl border border-slate-200 bg-white p-5">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#102447] text-sm font-semibold text-white">{i + 1}</span>
        <h3 className="mt-3 text-base font-semibold text-[#102447]">{t}</h3><p className="mt-1 text-sm text-slate-600">{d}</p>
      </li>
    ))}
  </ol>
);

const STEPS: Array<[string, string]> = [
  ['Identity', 'A patient signs up and gets a Health ID. Hospitals can also create a profile at the front desk with the patient present.'],
  ['Consent', 'A hospital or insurer asks for access with a reason, the record types it needs and a time. The patient approves, narrows or declines.'],
  ['Secure access', 'Only approved record types are visible, only until the end date. The patient can stop sharing at any time. QR sharing works the same way for one-off visits.'],
  ['Audit', 'Every request, approval, decline, expiry and record-list open is saved. The patient sees it in Access history.'],
];

export const HomePage: React.FC = () => (
  <>
    <div className="bg-[#F5F8FE]">
      <div className="mx-auto max-w-6xl px-5 py-14 sm:py-20 grid gap-12 lg:grid-cols-2 items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1769E8]/20 bg-white px-3 py-1 text-xs font-semibold text-[#1769E8]"><ShieldCheck className="h-3.5 w-3.5" /> Patient-controlled access</span>
          <h1 className="mt-4 text-4xl sm:text-5xl font-bold leading-tight text-[#102447]">Your Health.<br /><span className="text-[#1769E8]">One Secure Digital Identity.</span></h1>
          <p className="mt-4 text-base sm:text-lg text-slate-600 max-w-xl">SWASTHYA gives you a Health ID and a private record vault. Hospitals add reports and ask for access with a reason. You decide, and every step is recorded.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/login?tab=register" className="rounded-lg bg-[#1769E8] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1257C4]">Get Started</Link>
            <Link to="/for-hospitals" className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#102447] hover:bg-slate-50">For hospitals</Link>
            <Link to="/login" className="px-3 py-3 text-sm font-semibold text-[#1769E8] hover:underline">Try the demo</Link>
          </div>
        </div>
        <div className="relative w-full max-w-lg justify-self-center lg:justify-self-end pb-6">
          <HospitalArt className="w-full rounded-3xl shadow-xl" />
          <div className="absolute -top-3 left-3 sm:-left-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-md text-xs font-semibold text-[#102447]"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E8F0FD]"><Lock className="h-4 w-4 text-[#1769E8]" /></span><span>Encrypted at rest<span className="block font-normal text-slate-500">Each file has its own key</span></span></div>
          <div className="absolute -bottom-2 right-3 sm:-right-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-md text-xs font-semibold text-[#102447]"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E8F0FD]"><QrCode className="h-4 w-4 text-[#1769E8]" /></span><span>QR access with an end time<span className="block font-normal text-slate-500">Stop it any time</span></span></div>
          <div className="absolute bottom-10 left-4 hidden sm:block rounded-xl bg-[#102447] p-3 text-white shadow-lg w-44"><p className="text-[10px] text-blue-200">Example card, not a real person</p><p className="mt-2 text-sm font-bold">Example Name</p><p className="font-mono text-[11px] text-blue-300">SW-XXXX-XXXX</p></div>
        </div>
      </div>
      <div className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-6 grid gap-4 grid-cols-2 lg:grid-cols-4 text-sm font-semibold text-[#102447]">
          <div className="flex items-center gap-2"><CreditCard className="h-5 w-5 text-[#1769E8]" /> Digital Health ID</div>
          <div className="flex items-center gap-2"><FileSignature className="h-5 w-5 text-[#1769E8]" /> Medical Records</div>
          <div className="flex items-center gap-2"><FileLock2 className="h-5 w-5 text-[#1769E8]" /> Secure and Encrypted</div>
          <div className="flex items-center gap-2"><Building2 className="h-5 w-5 text-[#1769E8]" /> Hospital Desk</div>
        </div>
      </div>
    </div>
    <Section title="How it works" tone="tint"><Steps items={STEPS} /></Section>
    <Section title="What you get">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card icon={CreditCard} title="A Digital Health ID" text="A permanent Health ID and a card you can download or print." />
        <Card icon={FileLock2} title="Encrypted records" text="Documents are encrypted when stored. Each file has its own key." />
        <Card icon={FileSignature} title="Consent you control" text="Every request says who, why, which records and for how long. Access ends by itself." />
        <Card icon={ScrollText} title="Access history" text="See every request, approval, expiry and every time something was opened or blocked." />
      </div>
    </Section>
    <Section title="Who uses it" tone="tint">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card icon={UserRoundCheck} title="Patients" text="Keep records in one place. Share by QR for a visit, or approve a hospital's request. Take access back any time." />
        <Card icon={Building2} title="Hospitals and clinics" text="Create a profile at the front desk, add reports, and ask the patient for wider access with a clear reason. Until the patient approves, you see only what you added." />
        <Card icon={ShieldCheck} title="Insurers" text="Ask for access to a document list for a claim. You never see the files, and only after the patient approves." />
      </div>
    </Section>
    <Section title="Where the product stands">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm font-semibold text-[#102447]">Built and working</p>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {['Health ID and health card', 'Encrypted record vault, with a timeline and source labels', 'QR sharing with expiry, optional PIN and revoke', 'Consent requests with purpose, record types and duration', 'Access history and a tamper-evident audit log', 'Hospital and insurer desks, appointments, simple hospital staff accounts'].map((t) => <li key={t} className="flex gap-2"><Check className="w-4 h-4 mt-0.5 shrink-0 text-[#1769E8]" />{t}</li>)}
          </ul>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-sm font-semibold text-[#102447]">Planned, not built yet</p>
          <ul className="mt-3 space-y-2 text-sm text-slate-700">
            {['FHIR and ABDM integration (not built, not certified)', 'Family and caregiver access', 'Independent security audit', 'Fine-grained staff roles inside a hospital'].map((t) => <li key={t} className="flex gap-2"><CircleDashed className="w-4 h-4 mt-0.5 shrink-0 text-slate-400" />{t}</li>)}
          </ul>
          <p className="mt-3 text-xs text-slate-500">SWASTHYA is in active development. Please use sample data for now, not real medical records.</p>
        </div>
      </div>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link to="/login?tab=register" className="rounded-lg bg-[#1769E8] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1257C4]">Create your Health ID</Link>
        <Link to="/contact?topic=pilot" className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#102447] hover:bg-slate-50">Hospital? Request a pilot</Link>
      </div>
    </Section>
  </>
);

export const ForHospitalsPage: React.FC = () => (
  <>
    <PageHead title="For hospitals and clinics" lead="Add reports for your patients and ask for wider access the right way: with a reason, and with the patient's yes." />
    <Section>
      <Steps items={[
        ['Register', 'Create a hospital account. It is free. Insurers have their own sign-up.'],
        ['Find or create a patient', 'Look up a Health ID, or create a profile at the front desk with the patient present. New profiles get a quick manual review before uploads open.'],
        ['Add reports', 'Upload PDF, PNG or JPG reports. Files are checked and stored encrypted. You always see what you added.'],
        ['Ask for access', 'To see more than your own reports, say why, pick the record types and a time (1 to 90 days). The patient decides.'],
      ]} />
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Card icon={ShieldCheck} title="No access without a yes" text="Until the patient approves, you see only the reports your hospital added." />
        <Card icon={Timer} title="Access ends by itself" text="When the time is up, access stops. You can ask again." />
        <Card icon={ScrollText} title="Everything is recorded" text="Your requests and every time you open a record list are saved and shown to the patient." />
      </div>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link to="/hospital/register" className="rounded-lg bg-[#1769E8] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1257C4]">Register your hospital</Link>
        <Link to="/insurer/register" className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#102447] hover:bg-slate-50">Register as an insurer</Link>
        <Link to="/contact?topic=pilot" className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[#102447] hover:bg-slate-50">Request a pilot</Link>
      </div>
      <p className="mt-6 max-w-2xl text-xs text-slate-500">SWASTHYA is in active development. It does not replace your hospital software. Please use sample data while you try it.</p>
    </Section>
  </>
);

export const HowItWorksPage: React.FC = () => (
  <>
    <PageHead title="How it works" lead="Identity, consent, secure access and audit." />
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
        <Card icon={ScrollText} title="Audit trail" text="Account, sharing and consent actions are recorded in a tamper-evident log. Consent events cannot be edited or deleted." />
        <Card icon={FileSignature} title="Consent with an end date" text="Hospitals and insurers must give a reason, record types and a duration. Access stops by itself, and you can stop it sooner." />
        <Card icon={ShieldCheck} title="Limits on abuse" text="Sign-in, uploads and viewer links are rate limited. Uploads are scanned." />
        <Card icon={UserRoundCheck} title="Admins can't read records" text="Administrators manage accounts and support. They do not see your medical content." />
      </div>
      <p className="mt-6 max-w-2xl text-sm text-slate-600">Not done yet: an independent security audit, and FHIR or ABDM integration. We do not claim either. No system is perfectly secure. If you find a problem, please tell us on the <Link to="/contact" className="text-[#1769E8] font-semibold underline">contact page</Link>.</p>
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
  const [sp] = useSearchParams();
  const [f, setF] = useState({ name: '', email: '', message: sp.get('topic') === 'pilot' ? 'I would like to try SWASTHYA at my clinic or hospital. ' : '' });
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const cls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1769E8]/40 focus:border-[#1769E8]';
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
            <button disabled={state === 'busy'} className="rounded-lg bg-[#1769E8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1257C4] disabled:opacity-60">{state === 'busy' ? 'Sending' : 'Send message'}</button>
          </form>
        )}
      </Section>
    </>
  );
};

const Prose: React.FC<{ title: string; lead: string; items: Array<[string, string]> }> = ({ title, lead, items }) => (
  <>
    <PageHead title={title} lead={lead} />
    <Section><div className="max-w-2xl space-y-6">{items.map(([h, t]) => <div key={h}><h2 className="text-lg font-semibold text-[#102447]">{h}</h2><p className="mt-1 text-sm text-slate-700">{t}</p></div>)}</div></Section>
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
