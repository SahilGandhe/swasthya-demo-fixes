import React, { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Play } from 'lucide-react';

/**
 * The problem, told as a short concept film. The film is assembled from
 * AI-generated stills (no real patient footage) and labeled as such.
 */
export const ProblemFilm: React.FC = () => {
  const reduced = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [started, setStarted] = useState(false);

  const start = () => {
    setStarted(true);
    videoRef.current?.play().catch(() => {});
  };

  return (
    <section aria-labelledby="problem-heading" className="relative bg-[#123047] py-20 lg:py-28">
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-5 lg:grid-cols-12 lg:px-8">
        <motion.div
          initial={reduced ? {} : { opacity: 0, y: 24 }}
          whileInView={reduced ? {} : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-5"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-300">The problem</p>
          <h2 id="problem-heading" className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Medical history lives in folders, drawers and forgotten printouts.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            When records are fragmented across hospitals and labs, every new consultation starts from zero.
            Patients carry files and hope nothing is missing. Doctors decide without the full picture.
            This short film shows the everyday reality SWASTHYA is built to fix.
          </p>
        </motion.div>

        <motion.div
          initial={reduced ? {} : { opacity: 0, scale: 0.97 }}
          whileInView={reduced ? {} : { opacity: 1, scale: 1 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-7"
        >
          <div className="relative overflow-hidden rounded-2xl border border-white/15 shadow-2xl shadow-black/40">
            <video
              ref={videoRef}
              src="/landing/21-film.mp4"
              poster="/landing/film-poster.jpg"
              controls={started}
              playsInline
              preload="metadata"
              className="aspect-video w-full bg-black object-cover"
              aria-label="Concept film: the problem of fragmented medical records"
              onPause={() => setStarted(true)}
            />
            {!started && (
              <button
                type="button"
                onClick={start}
                className="absolute inset-0 flex items-center justify-center bg-black/30 transition-colors hover:bg-black/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-300"
                aria-label="Play the concept film"
              >
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/90 text-[#123047] shadow-xl transition-transform hover:scale-105">
                  <Play className="ml-1 h-6 w-6 fill-current" aria-hidden="true" />
                </span>
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </section>
  );
};
