import express from 'express';

/**
 * Express 4 never forwards async route-handler rejections to error middleware: a throw inside an
 * `async (req, res)` handler became an unhandled promise rejection and the request hung forever
 * (observed on the admin two-step login when a TOTP secret could not be unwrapped). Wrap every
 * async handler registered on any Router so rejections reach the global API error fallback,
 * which answers with a clean generic 500. Import this module before any route module.
 */
type Handler = (...args: any[]) => unknown;
const proto = (express as any).Router?.prototype as Record<string, (...args: any[]) => unknown> | undefined;
if (proto) {
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'all']) {
    const orig = proto[m];
    if (typeof orig !== 'function') continue;
    proto[m] = function (this: unknown, ...args: unknown[]) {
      const wrapped = args.map((a) =>
        typeof a === 'function' && (a as Handler).constructor.name === 'AsyncFunction'
          ? (req: unknown, res: unknown, next: (e?: unknown) => void) =>
              Promise.resolve((a as Handler)(req, res, next)).catch(next)
          : a,
      );
      return orig.apply(this, wrapped);
    };
  }
}
