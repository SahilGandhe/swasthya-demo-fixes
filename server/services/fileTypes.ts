export type DetectedType = { mime: string; ext: string };
export const SERVABLE_MIME = new Set(['application/pdf', 'image/png', 'image/jpeg', 'text/plain', 'application/dicom']);

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Decide the real file type from the file's own bytes (not the extension or declared MIME). */
export function detectFileType(head: Buffer, wholeFileIfSmall = true): DetectedType | null {
  const buf = head;
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: '.pdf' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG)) return { mime: 'image/png', ext: '.png' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (buf.length >= 132 && buf.subarray(128, 132).toString('latin1') === 'DICM') return { mime: 'application/dicom', ext: '.dcm' };
  if (wholeFileIfSmall && buf.length > 0 && !buf.includes(0)) {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buf);
      return { mime: 'text/plain', ext: '.txt' };
    } catch {
      // A multi-byte character cut at the sample boundary is fine; a real binary is not.
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(buf.subarray(0, Math.max(0, buf.length - 3)));
        return { mime: 'text/plain', ext: '.txt' };
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Reject images that would decode into an absurd number of pixels (decompression bombs). */
export function imageDimensionsTooLarge(head: Buffer, mime: string, maxPixels = 120_000_000): boolean {
  if (mime === 'image/png' && head.length >= 24) {
    const w = head.readUInt32BE(16);
    const h = head.readUInt32BE(20);
    return w * h > maxPixels;
  }
  if (mime === 'image/jpeg') {
    let i = 2;
    while (i + 9 < head.length) {
      if (head[i] !== 0xff) { i++; continue; }
      const marker = head[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const h = head.readUInt16BE(i + 5);
        const w = head.readUInt16BE(i + 7);
        return w * h > maxPixels;
      }
      const len = head.readUInt16BE(i + 2);
      i += 2 + len;
    }
  }
  return false;
}
