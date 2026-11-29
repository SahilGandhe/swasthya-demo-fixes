import fs from 'node:fs';
import path from 'node:path';

// OCR is CPU-heavy: run at most 2 at a time and give up after 30s so a burst of
// image uploads cannot starve the whole server.
let ocrRunning = 0;
const OCR_MAX_CONCURRENT = 2;
const OCR_TIMEOUT_MS = 30_000;

// Real local OCR for image uploads (tesseract.js runs on-device in this server - no
// external service, account or key involved). OCR output is marked as
// auto-extracted so nobody mistakes it for verified transcription.
const TESSDATA_DIR = path.resolve(process.cwd(), 'tessdata');
export async function ocrImageBuffer(buf: Buffer): Promise<string | null> {
  // Skip (honest "not searchable" label) when the language data is missing or the server is busy,
  // instead of letting a failed OCR worker take the whole server down.
  if (!fs.existsSync(path.join(TESSDATA_DIR, 'eng.traineddata.gz'))) return null;
  if (ocrRunning >= OCR_MAX_CONCURRENT) return null;
  ocrRunning += 1;
  let worker: Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>> | null = null;
  let timer: NodeJS.Timeout | undefined;
  try {
    const { createWorker } = await import('tesseract.js');
    const work = (async () => {
      worker = await createWorker('eng', undefined, {
        langPath: TESSDATA_DIR,
        cacheMethod: 'none',
        errorHandler: () => {
          // Worker-level errors are handled by the promise rejection below; never let them become uncaught.
        },
      });
      const { data } = await worker.recognize(buf);
      return (data.text || '').trim();
    })();
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('OCR timed out')), OCR_TIMEOUT_MS);
    });
    const text = await Promise.race([work, timeout]);
    return text.length > 0 ? text : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    ocrRunning -= 1;
    try {
      await (worker as { terminate?: () => Promise<unknown> } | null)?.terminate?.();
    } catch {
      // ignore
    }
  }
}

