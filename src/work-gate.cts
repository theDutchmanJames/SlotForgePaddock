'use strict';
const closingError = () =>
  Object.assign(Error('Paddock is closing. Reopen it before retrying.'), { code: 'APP_CLOSING' });
type Task = () => unknown;
class WorkGate {
  declare closing: boolean;
  declare tasks: Set<Promise<unknown>>;
  declare stopListeners: Set<() => void>;
  constructor() {
    this.closing = false;
    this.tasks = new Set();
    this.stopListeners = new Set();
  }
  run<T>(fn: () => T | Promise<T>): Promise<T> {
    if (this.closing) return Promise.reject(closingError());
    const job = Promise.resolve().then(fn);
    this.tasks.add(job);
    // Observe rejection without turning it into an unhandled cleanup promise.
    job.then(
      () => this.tasks.delete(job),
      () => this.tasks.delete(job)
    );
    return job;
  }
  onStop(fn: () => void): () => boolean {
    if (this.closing) fn();
    else this.stopListeners.add(fn);
    return () => this.stopListeners.delete(fn);
  }
  stop(): void {
    if (this.closing) return;
    this.closing = true;
    for (const fn of this.stopListeners) fn();
    this.stopListeners.clear();
  }
  async idle(): Promise<void> {
    while (this.tasks.size) await Promise.allSettled([...this.tasks]);
  }
}
/** Wraps an HTTP handler: refused while closing; a running request finishes before the gate is idle. */
function http(
  gate: WorkGate,
  handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => unknown,
  { drainTimeoutMs = 10000 } = {}
) {
  return (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => {
    if (gate.closing) {
      res.writeHead(503, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Connection': 'close',
        'Retry-After': '2'
      });
      res.end(JSON.stringify({ error: 'Paddock is closing. Retry when the host is available.', code: 'HOST_CLOSING' }));
      req.resume();
      return;
    }
    const sent = new Promise(resolve => {
      res.once('finish', resolve);
      res.once('close', resolve);
    });
    void gate
      .run(async () => {
        try {
          await handler(req, res);
        } catch {
          res.destroy();
        } finally {
          // Bound only delivery of a completed response. Never time out a handler:
          // a disconnected or slow reader must not interrupt an accepted write.
          let timer: NodeJS.Timeout | undefined;
          const dispose = gate.onStop(() => {
            if (!res.writableFinished && !res.destroyed) {
              timer = setTimeout(() => res.destroy(), drainTimeoutMs);
              timer.unref?.();
            }
          });
          try {
            await sent;
          } finally {
            dispose();
            clearTimeout(timer);
          }
        }
      })
      .catch(() => res.destroy());
  };
}
const api = { WorkGate, http, closingError };
module.exports = api;
export type WorkGateApi = typeof api;
