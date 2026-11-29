import React, { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Play } from 'lucide-react';

/**
 * Step-by-step product tutorial, recorded from the live demo with synthetic
 * data. Chapter buttons seek the video to the matching step.
 */
const CHAPTERS = [
  { time: 0, label: 'Welcome' },
  { time: 6, label: 'Register & get a Health ID' },
  { time: 17, label: 'Your Health ID' },
  { time: 21, label: 'Upload a record' },
  { time: 32, label: 'Share with consent' },
  { time: 40, label: 'Grant authorized' },
  { time: 46, label: 'Doctor clinical desk' },
  { time: 50, label: 'The consented record' },
];

export const DemoSection: React.FC = () => {
  const reduced = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [started, setStarted] = useState(false);
  const [activeChapter, setActiveChapter] = useState(0);

  const seek = (time: number, index: number) => {
    setActiveChapter(index);
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = time;
    setStarted(true);
    v.play().catch(() => {});
  };

  return (
    <section id="demo" aria-labelledby="demo-heading" className="relative bg-[#123047] py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-5 lg:px-8">
        <motion.div
          initial={reduced ? {} : { opacity: 0, y: 24 }}
          whileInView={reduced ? {} : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto max-w-2xl text-center"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-300">Product demo</p>
          <h2 id="demo-heading" className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            See the platform work, step by step
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            A guided walkthrough of the actual running product, with voiceover and captions: registering a
            new patient and getting a Health ID, uploading a record, granting consent, and the doctor's
            view of exactly what was shared.
          </p>
        </motion.div>

        <div className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <motion.div
            initial={reduced ? {} : { opacity: 0, scale: 0.97 }}
            whileInView={reduced ? {} : { opacity: 1, scale: 1 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-8"
          >
            <div className="relative overflow-hidden rounded-2xl border border-white/15 shadow-2xl shadow-black/40">
              <video
                ref={videoRef}
                src="/landing/1-tutorial-final.mp4"
                poster="/landing/4-poster-new.jpg"
                controls={started}
                playsInline
                preload="metadata"
                className="aspect-video w-full bg-black object-cover"
                aria-label="Step-by-step tutorial of the SWASTHYA demo"
              >
                <track
                  kind="captions"
                  src="/landing/tutorial-captions.vtt"
                  srcLang="en"
                  label="English"
                  default
                />
              </video>
              {!started && (
                <button
                  type="button"
                  onClick={() => seek(0, 0)}
                  className="absolute inset-0 flex items-center justify-center bg-black/30 transition-colors hover:bg-black/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-300"
                  aria-label="Play the product tutorial"
                >
                  <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/90 text-[#123047] shadow-xl transition-transform hover:scale-105">
                    <Play className="ml-1 h-6 w-6 fill-current" aria-hidden="true" />
                  </span>
                </button>
              )}
            </div>
          </motion.div>

          <motion.div
            initial={reduced ? {} : { opacity: 0, x: 22 }}
            whileInView={reduced ? {} : { opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-4"
          >
            <ol className="space-y-2">
              {CHAPTERS.map((c, i) => (
                <li key={c.label}>
                  <button
                    type="button"
                    onClick={() => seek(c.time, i)}
                    aria-current={activeChapter === i}
                    className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-start text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${
                      activeChapter === i
                        ? 'border-teal-400/50 bg-white/10 text-white'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                        activeChapter === i ? 'bg-teal-400 text-[#123047]' : 'bg-white/10 text-slate-300'
                      }`}
                      aria-hidden="true"
                    >
                      {i + 1}
                    </span>
                    {c.label}
                  </button>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-xs leading-relaxed text-slate-400">
              Every screen in this tutorial is the real demo application.
            </p>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
