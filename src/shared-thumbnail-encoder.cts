'use strict';
const { randomUUID }: typeof import('node:crypto') = require('node:crypto');
// Renderer replies are accepted only from the current window's main frame.
type Window = import('electron').BrowserWindow;
interface Job {
  id: string;
  source: string | null;
  resolve(value: string): void;
  reject(error: Error): void;
  timer?: NodeJS.Timeout;
  sent?: boolean;
}
class SharedThumbnailEncoder {
  declare getWindow: () => Window | null | undefined;
  declare url: string;
  declare timeout: number;
  declare pending: Map<string, Job>;
  declare ready: boolean;
  constructor({
    getWindow,
    url,
    timeout = 20000
  }: {
    getWindow: () => Window | null | undefined;
    url: string;
    timeout?: number;
  }) {
    this.getWindow = getWindow;
    this.url = url;
    this.timeout = timeout;
    this.pending = new Map();
    this.ready = false;
  }
  owns(event: import('electron').IpcMainEvent): boolean {
    const win = this.getWindow();
    return !!(
      win &&
      !win.isDestroyed() &&
      !event.sender.isDestroyed() &&
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame &&
      event.senderFrame?.url === this.url
    );
  }
  markReady(event: import('electron').IpcMainEvent) {
    if (!this.owns(event)) return;
    this.ready = true;
    for (const job of this.pending.values()) this.send(job);
  }
  send(job: Job) {
    if (!this.ready || job.sent) return;
    const win = this.getWindow();
    if (!win || win.isDestroyed()) return;
    job.sent = true;
    try {
      win.webContents.send('sf:shared-thumbnail', { id: job.id, source: job.source });
      job.source = null;
    } catch (error) {
      this.finish(job, error as Error);
    }
  }
  encode(source: string): Promise<string> {
    return new Promise((resolve, reject) => {
      if (this.pending.size >= 32) return reject(Error('Photo preview worker is busy.'));
      const job: Job = { id: randomUUID(), source, resolve, reject };
      job.timer = setTimeout(() => this.finish(job, Error('Photo preview generation timed out.')), this.timeout);
      job.timer.unref?.();
      this.pending.set(job.id, job);
      this.send(job);
    });
  }
  finish(job: Job, error: Error | null, data?: string) {
    if (!this.pending.delete(job.id)) return;
    clearTimeout(job.timer);
    job.source = null;
    if (error) job.reject(error);
    else job.resolve(data!);
  }
  receive(event: import('electron').IpcMainEvent, id: string, data: unknown) {
    if (!this.owns(event)) return;
    const job = this.pending.get(id);
    if (!job || !job.sent) return;
    this.finish(job, typeof data === 'string' ? null : Error('Photo preview could not be generated.'), data as string);
  }
  reset() {
    this.ready = false;
    for (const job of this.pending.values()) this.finish(job, Error('Photo preview worker was interrupted.'));
  }
}
const api = { SharedThumbnailEncoder };
module.exports = api;
export type SharedThumbnailEncoderApi = typeof api;
