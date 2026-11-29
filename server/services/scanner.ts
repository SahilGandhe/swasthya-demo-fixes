import net from 'node:net';

/**
 * Upload content scanner.
 *
 * Built-in layer (always on, no external service): flags the EICAR antivirus test string, embedded
 * executables inside documents/images, script payloads hidden in images (polyglots) and active
 * content in PDFs (JavaScript, Launch actions). It is a first filter, NOT a malware engine.
 *
 * Optional layer: when CLAMAV_HOST is set, every file is also streamed to a ClamAV daemon (clamd,
 * INSTREAM protocol). ClamAV is free software but needs a host to run on, so it is off by default.
 * Until it is configured, uploads are marked "basic_checks_only" rather than "clean".
 */
const EICAR = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
const OVERLAP = 64;

const MARKERS: Array<{ re: Buffer; label: string; only?: string[] }> = [
  { re: EICAR, label: 'antivirus test signature' },
  { re: Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1'), label: 'embedded Windows executable', only: ['image/png', 'image/jpeg', 'application/pdf'] },
  { re: Buffer.from('\x7fELF', 'latin1'), label: 'embedded Linux executable', only: ['image/png', 'image/jpeg', 'application/pdf'] },
  { re: Buffer.from('<?php', 'latin1'), label: 'server-side script in file', only: ['image/png', 'image/jpeg', 'application/pdf', 'application/dicom'] },
  { re: Buffer.from('<script', 'latin1'), label: 'script tag in file', only: ['image/png', 'image/jpeg', 'application/dicom'] },
  { re: Buffer.from('/JavaScript', 'latin1'), label: 'PDF JavaScript action', only: ['application/pdf'] },
  { re: Buffer.from('/JS ', 'latin1'), label: 'PDF JavaScript action', only: ['application/pdf'] },
  { re: Buffer.from('/Launch', 'latin1'), label: 'PDF launch action', only: ['application/pdf'] },
];

export class StreamScanner {
  private tail: Buffer = Buffer.alloc(0);
  findings = new Set<string>();
  private clam: ClamStream | null = null;
  private mime: string;
  constructor(mime: string) {
    this.mime = mime;
    if (process.env.CLAMAV_HOST) this.clam = new ClamStream(process.env.CLAMAV_HOST, Number(process.env.CLAMAV_PORT || 3310));
  }
  async push(chunk: Buffer) {
    const window = this.tail.length ? Buffer.concat([this.tail, chunk]) : chunk;
    for (const m of MARKERS) {
      if (m.only && !m.only.includes(this.mime)) continue;
      if (window.includes(m.re)) this.findings.add(m.label);
    }
    this.tail = window.subarray(Math.max(0, window.length - OVERLAP));
    if (this.clam) await this.clam.push(chunk);
  }
  async finish(): Promise<{ status: 'clean_clamav' | 'basic_checks_only' | 'infected' | 'scanner_error'; detail: string }> {
    let clamResult: string | null = null;
    let clamError = false;
    if (this.clam) {
      try { clamResult = await this.clam.finish(); } catch { clamError = true; }
    }
    if (clamResult && /FOUND/.test(clamResult)) this.findings.add(`ClamAV: ${clamResult.replace(/^stream:\s*/, '')}`);
    if (this.findings.size) return { status: 'infected', detail: [...this.findings].join('; ') };
    if (clamError) return { status: 'scanner_error', detail: 'ClamAV was configured but unreachable' };
    if (clamResult) return { status: 'clean_clamav', detail: 'ClamAV: no threats found' };
    return { status: 'basic_checks_only', detail: 'Built-in checks passed. No antivirus engine configured.' };
  }
}

class ClamStream {
  private sock: net.Socket;
  private done: Promise<string>;
  constructor(host: string, port: number) {
    this.sock = net.connect({ host, port });
    this.sock.write('zINSTREAM\0');
    this.done = new Promise((resolve, reject) => {
      let out = '';
      this.sock.on('data', (d) => (out += d.toString()));
      this.sock.on('end', () => resolve(out.replace(/\0/g, '').trim()));
      this.sock.on('error', reject);
      this.sock.setTimeout(120_000, () => reject(new Error('clamd timeout')));
    });
    this.done.catch(() => undefined);
  }
  async push(chunk: Buffer) {
    for (let i = 0; i < chunk.length; i += 1_000_000) {
      const part = chunk.subarray(i, i + 1_000_000);
      const len = Buffer.alloc(4);
      len.writeUInt32BE(part.length);
      if (!this.sock.write(Buffer.concat([len, part]))) await new Promise<void>((r) => this.sock.once('drain', () => r()));
    }
  }
  async finish() {
    this.sock.write(Buffer.alloc(4));
    return this.done;
  }
}
