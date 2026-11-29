// Downloads the open-source Tesseract English language data once, at setup.
// After this one download, OCR runs 100% locally - no external service is ever
// called at runtime and no document leaves the machine.
// Safe to re-run: skips when the file is already present and intact.
import { createHash } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const TESSDATA_DIR = path.resolve(process.cwd(), 'tessdata');
const TARGET = path.join(TESSDATA_DIR, 'eng.traineddata.gz');
const URL = 'https://tessdata.projectnaptha.com/4.0.0/eng.traineddata.gz'; // official tesseract.js data mirror
const EXPECTED_SHA256 = 'ed350f3752f81ee8'; // prefix check of the pinned file we tested with

function sha256Prefix(buf) {
  return createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

if (existsSync(TARGET) && sha256Prefix(readFileSync(TARGET)) === EXPECTED_SHA256) {
  console.log('[setup-ocr] tessdata/eng.traineddata.gz already present and verified - skipping download.');
  process.exit(0);
}

console.log('[setup-ocr] Downloading English OCR language data (one-time, official tesseract.js data mirror)...');
try {
  const res = await fetch(URL, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256Prefix(buf);
  if (got !== EXPECTED_SHA256) {
    throw new Error(`integrity mismatch (got ${got}, expected ${EXPECTED_SHA256}...)`);
  }
  mkdirSync(TESSDATA_DIR, { recursive: true });
  writeFileSync(TARGET, buf);
  console.log('[setup-ocr] Done. OCR is ready and runs fully offline from here.');
} catch (err) {
  // Do not fail the whole install: the app works without OCR, and uploads are
  // honestly labeled. OCR can be set up later with: npm run setup:ocr
  console.warn(`[setup-ocr] WARNING: language data download failed (${err.message}).`);
  console.warn('[setup-ocr] Image OCR will stay unavailable until you run: npm run setup:ocr');
}
