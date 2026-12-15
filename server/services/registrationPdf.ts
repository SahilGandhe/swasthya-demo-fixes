// Registration documents (PDF) attached to onboarding email.
//
// Generated on the server with pdfkit, one function per account type. They carry the brand, the
// account's public identifier and a QR code, and they never contain medical content: a patient PDF
// has the person's name, Health ID, account details and registration date, nothing clinical.
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { appUrl, istDate, istTime } from './emailTemplates.ts';

const TEAL = '#087F8C';
const DARK = '#123047';
const MUTED = '#64748B';
const BORDER = '#E2E8F0';
const SOFT = '#F1F7F8';

export type PdfField = { label: string; value: string; mono?: boolean; strong?: boolean };

export type PdfSpec = {
  documentTitle: string;
  subtitle: string;
  referenceLabel: string;
  reference: string;
  fields: PdfField[];
  qr?: { value: string; caption: string };
  statusBadge?: { text: string; tone: 'pending' | 'ok' | 'bad' };
  note?: string;
};

const TONES: Record<'pending' | 'ok' | 'bad', { bg: string; fg: string }> = {
  pending: { bg: '#FEF3C7', fg: '#92400E' },
  ok: { bg: '#DCFCE7', fg: '#166534' },
  bad: { bg: '#FEE2E2', fg: '#991B1B' },
};

function logoPath(): string | null {
  for (const candidate of [
    path.resolve(process.cwd(), 'public', 'brand', 'swasthya-icon-512.png'),
    path.resolve(process.cwd(), 'public', 'brand', 'swasthya-icon-192.png'),
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** Renders the document and resolves to the finished PDF bytes. */
export async function renderRegistrationPdf(spec: PdfSpec): Promise<Buffer> {
  const qrPng = spec.qr ? await QRCode.toBuffer(spec.qr.value, { width: 420, margin: 1, color: { dark: DARK, light: '#FFFFFF' } }) : null;

  const doc = new PDFDocument({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 }, info: { Title: spec.documentTitle, Author: 'Swasthya | Powered by OriginStack.ai' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageW = doc.page.width;
  const left = 56;
  const right = pageW - 56;

  // Header band
  doc.rect(0, 0, pageW, 108).fill(DARK);
  doc.rect(0, 104, pageW, 4).fill(TEAL);
  const logo = logoPath();
  if (logo) {
    try {
      doc.image(logo, left, 30, { width: 40, height: 40 });
    } catch {
      /* a missing logo must never stop the document */
    }
  }
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(19).text('SWASTHYA', left + 52, 34, { characterSpacing: 1.6 });
  doc.fillColor('#9FD6DC').font('Helvetica').fontSize(9.5).text('Powered by OriginStack.ai', left + 52, 58);
  doc.fillColor('#9FD6DC').fontSize(8.5).text('Build • Innovate • Grow', right - 200, 58, { width: 200, align: 'right' });
  doc.fillColor('#FFFFFF').fontSize(8.5).text('Digital Health Record Platform', right - 200, 34, { width: 200, align: 'right' });

  let y = 142;
  doc.fillColor(DARK).font('Helvetica-Bold').fontSize(20).text(spec.documentTitle, left, y, { width: right - left });
  y = doc.y + 4;
  doc.fillColor(MUTED).font('Helvetica').fontSize(10).text(spec.subtitle, left, y, { width: right - left });
  y = doc.y + 16;

  if (spec.statusBadge) {
    const tone = TONES[spec.statusBadge.tone];
    const label = spec.statusBadge.text.toUpperCase();
    doc.font('Helvetica-Bold').fontSize(9);
    const w = doc.widthOfString(label) + 26;
    doc.roundedRect(left, y, w, 22, 11).fill(tone.bg);
    doc.fillColor(tone.fg).text(label, left + 13, y + 7, { characterSpacing: 0.6 });
    y += 36;
  }

  // Fields
  const valueX = left + 190;
  const valueW = right - valueX;
  doc.fontSize(10.5);
  for (const f of spec.fields) {
    const labelH = doc.font('Helvetica').fontSize(9.5).heightOfString(f.label, { width: 170 });
    doc.font(f.mono ? 'Courier-Bold' : f.strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(f.mono ? 12.5 : 11);
    const valueH = doc.heightOfString(f.value, { width: valueW });
    const rowH = Math.max(labelH, valueH) + 14;

    doc.fillColor(SOFT).rect(left, y, right - left, rowH).fill();
    doc.fillColor(MUTED).font('Helvetica').fontSize(9.5).text(f.label, left + 12, y + 7, { width: 170 });
    doc
      .fillColor(DARK)
      .font(f.mono ? 'Courier-Bold' : f.strong ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(f.mono ? 12.5 : 11)
      .text(f.value, valueX, y + 7, { width: valueW - 12 });
    y += rowH + 2;
  }

  // QR block
  if (qrPng && spec.qr) {
    y += 14;
    const boxW = 196;
    doc.roundedRect(right - boxW, y, boxW, 226, 10).lineWidth(1).strokeColor(BORDER).stroke();
    doc.image(qrPng, right - boxW + 28, y + 14, { width: 140, height: 140 });
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(spec.qr.caption, right - boxW + 10, y + 160, { width: boxW - 20, align: 'center' });
    doc.fillColor(DARK).font('Helvetica-Bold').fontSize(8.5).text(spec.qr.value, right - boxW + 10, y + 190, { width: boxW - 20, align: 'center', characterSpacing: 1 });
  }

  if (spec.note) {
    const noteW = qrPng ? right - left - 210 : right - left;
    doc.fillColor(SOFT).rect(left, y, noteW, 84).fill();
    doc.rect(left, y, 3, 84).fill(TEAL);
    doc.fillColor('#334155').font('Helvetica').fontSize(9).text(spec.note, left + 12, y + 10, { width: noteW - 24, lineGap: 2 });
  }

  // Footer
  const footerY = doc.page.height - 74;
  doc.moveTo(left, footerY).lineTo(right, footerY).lineWidth(1).strokeColor(BORDER).stroke();
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5);
  doc.text('Swasthya | Powered by OriginStack.ai | Build • Innovate • Grow', left, footerY + 10, { width: right - left });
  doc.text(`Generated ${istTime(new Date())}  ·  Reference ${spec.reference}`, left, footerY + 24, { width: right - left });
  doc.fillColor('#94A3B8').fontSize(8).text(`${appUrl()}  ·  This document confirms registration only. It is not a government-issued identity document.`, left, footerY + 38, { width: right - left });

  doc.end();
  return done;
}

export function patientPdfSpec(input: {
  fullName: string;
  healthId: string;
  email: string | null;
  phone: string | null;
  registeredAt: string;
  reference: string;
}): PdfSpec {
  return {
    documentTitle: 'Patient Registration Confirmation',
    subtitle: 'Your SWASTHYA account is registered and your Digital Health ID has been issued.',
    referenceLabel: 'Health ID',
    reference: input.healthId,
    fields: [
      { label: 'Patient name', value: input.fullName, strong: true },
      { label: 'Health ID', value: input.healthId, mono: true, strong: true },
      { label: 'Registered email', value: input.email || 'Not provided' },
      { label: 'Registered mobile', value: input.phone || 'Not provided' },
      { label: 'Registration date', value: istDate(input.registeredAt) },
      { label: 'Account status', value: 'Registered · Profile under standard review' },
    ],
    qr: { value: input.healthId, caption: 'Show this QR at a hospital desk, or give them your Health ID.' },
    note:
      'Keep this document. Your Health ID identifies your records at any hospital using SWASTHYA. Nothing in your health profile is shared without your approval, given from your own login. Upload reports, choose what to share, and revoke access at any time.',
  };
}

export function hospitalPdfSpec(input: {
  hospitalName: string;
  hospitalCode: string;
  city: string;
  orgType: string;
  staffName: string;
  email: string;
  registeredAt: string;
  verificationStatus: string;
  reference: string;
}): PdfSpec {
  const status = input.verificationStatus === 'approved' ? 'Approved' : input.verificationStatus === 'rejected' ? 'Rejected' : 'Pending Verification';
  return {
    documentTitle: 'Hospital Registration Confirmation',
    subtitle: 'Your organisation has been registered on SWASTHYA. This document records the details you submitted.',
    referenceLabel: 'Hospital ID',
    reference: input.hospitalCode,
    statusBadge: { text: status, tone: input.verificationStatus === 'approved' ? 'ok' : input.verificationStatus === 'rejected' ? 'bad' : 'pending' },
    fields: [
      { label: 'Hospital name', value: input.hospitalName, strong: true },
      { label: 'Hospital ID', value: input.hospitalCode, mono: true, strong: true },
      { label: 'City', value: input.city },
      { label: 'Organisation type', value: input.orgType === 'insurer' ? 'Insurance company' : 'Hospital' },
      { label: 'Contact person', value: input.staffName },
      { label: 'Registered email', value: input.email },
      { label: 'Registration date', value: istDate(input.registeredAt) },
      { label: 'Verification status', value: status, strong: true },
    ],
    note:
      input.verificationStatus === 'approved'
        ? 'Your organisation has been reviewed and approved by a SWASTHYA administrator. Hospital staff accounts can search a patient by Health ID, upload reports they are given, and request access that only the patient can grant.'
        : 'This registration is not verified yet. A SWASTHYA administrator reviews the submitted details before the organisation is shown as approved. Until then, do not represent this account as a verified or approved hospital.',
  };
}

export function providerPdfSpec(input: {
  providerName: string;
  providerCode: string | null;
  email: string;
  registeredAt: string;
  verificationStatus: string;
  reference: string;
}): PdfSpec {
  const status = input.verificationStatus === 'approved' ? 'Approved' : input.verificationStatus === 'rejected' ? 'Rejected' : 'Pending Verification';
  return {
    documentTitle: 'Provider Registration Confirmation',
    subtitle: 'Your healthcare provider account has been registered on SWASTHYA.',
    referenceLabel: 'Provider ID',
    reference: input.providerCode || 'Issued on verification',
    statusBadge: { text: status, tone: input.verificationStatus === 'approved' ? 'ok' : input.verificationStatus === 'rejected' ? 'bad' : 'pending' },
    fields: [
      { label: 'Provider name', value: input.providerName, strong: true },
      { label: 'Provider ID', value: input.providerCode || 'Issued on verification', mono: true },
      { label: 'Registered email', value: input.email },
      { label: 'Registration date', value: istDate(input.registeredAt) },
      { label: 'Verification status', value: status, strong: true },
    ],
    note:
      'Patient records are never visible to a provider without that patient approving access from their own login. Access can be narrowed, time-limited and revoked by the patient at any time.',
  };
}
