'use strict';
// Only URLs issued to this window can access originals. Paths/hashes are not
// accepted from a renderer request. Leases preserve open editors and viewers.
import type { AssetMeta, LazyAsset } from '../types/any-src-services.js';
const { randomUUID }: typeof import('node:crypto') = require('node:crypto'),
  fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs');
/** A photograph issued to the window under a paddock-media: URL. */
interface Entry {
  meta: AssetMeta;
  /** The stored original, or null for a photograph not saved yet. */
  source: LazyAsset | null;
  /** An unsaved photograph's data URL while it is not staged in a file. */
  value: string | null;
  touched: number;
  /** The temporary file that holds an unsaved photograph. */
  staged?: string;
  /** Cars that show it as their main photo, by collection file. */
  mainPhotos?: Map<string, Set<string>>;
}
/** A photograph as media-reader.cjs answers it. */
interface MediaBytes {
  mime: string;
  bytes: Buffer;
}
type Fields = { [key: string]: unknown };
const childContext = (object: { readonly path?: unknown }, key: string, literal: boolean): [unknown, boolean] => {
  const patch = key === 'value' && Array.isArray(object.path),
    field = patch ? object.path.at(-1) : key;
  return [
    field,
    literal ||
      field === 'custom' ||
      field === 'choices' ||
      (patch && object.path.some((k: unknown) => k === 'custom' || k === 'choices'))
  ];
};
const photoContext = (key: unknown, literal: boolean) => !literal && (key === undefined || key === 'picture' || key === 'data');
class RendererMedia {
  declare clock: () => number;
  declare grace: number;
  declare folder: string | undefined;
  /** Staged files that could not be removed yet, with their size. */
  declare retired: Map<string, number>;
  /** URL by hash. */
  declare byHash: Map<string, string>;
  declare byUrl: Map<string, Entry>;
  declare lease: Set<string> | null;
  declare stagedBytes: number;
  declare reader:
    | { write(file: string, job: { hash: string; staged: boolean }, expected: null): Promise<MediaBytes> }
    | undefined;
  constructor(options: { clock?: () => number; grace?: number; folder?: string } = {}) {
    this.clock = options.clock || Date.now;
    this.grace = options.grace ?? 60000;
    this.folder = options.folder;
    this.clear();
  }
  clear() {
    if (this.byUrl)
      for (const e of this.byUrl.values())
        if (e.staged)
          try {
            fs.unlinkSync(e.staged);
          } catch {}
    if (this.retired)
      for (const file of this.retired.keys())
        try {
          fs.unlinkSync(file);
        } catch {}
    this.retired = new Map<string, number>();
    this.byHash = new Map<string, string>();
    this.byUrl = new Map<string, Entry>();
    this.lease = null;
    this.stagedBytes = 0;
  }
  removeStage(entry: Entry) {
    if (!entry.staged) return;
    try {
      fs.unlinkSync(entry.staged);
      this.stagedBytes -= entry.meta.encodedBytes;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') this.stagedBytes -= entry.meta.encodedBytes;
      else this.retired.set(entry.staged, entry.meta.encodedBytes);
    }
    delete entry.staged;
  }
  leaseOpen(open: unknown) {
    if (open && !this.lease) this.lease = new Set<string>(this.byUrl.keys());
    if (!open) this.lease = null;
  }
  register(value: string | LazyAsset): string {
    const source = typeof value === 'string' ? null : value,
      meta = source?.meta || lazy.metadata(value as string);
    let url = this.byHash.get(meta.hash),
      entry = url && this.byUrl.get(url);
    if (!entry) {
      url = 'paddock-media://image/' + randomUUID();
      entry = { meta, source, value: source ? null : (value as string), touched: this.clock() };
      if (!source && this.folder) {
        if (this.stagedBytes + meta.encodedBytes > 200 * 1024 * 1024)
          throw Error('Temporary photographs exceed 200 MiB. Save or close the open editor before adding more.');
        fs.mkdirSync(this.folder, { recursive: true });
        entry.staged = path.join(this.folder, randomUUID() + '.media');
        fs.writeFileSync(entry.staged, value as string, { encoding: 'utf8', flag: 'wx' });
        entry.value = null;
        this.stagedBytes += meta.encodedBytes;
      }
      this.byHash.set(meta.hash, url);
      this.byUrl.set(url, entry);
    } else if (source) {
      entry.source = source;
      entry.value = null;
      this.removeStage(entry);
    }
    entry.touched = this.clock();
    this.lease?.add(url!);
    return url!;
  }
  project(value: unknown, key?: unknown, literal = false): unknown {
    if (photoContext(key, literal) && typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(value))
      return this.register(value);
    if (Array.isArray(value)) return value.map((v): unknown => this.project(v, key, literal));
    if (key === 'cars' && !literal && value && typeof (value as Fields).id === 'string') {
      const asset = lazy.property(value, 'picture');
      if (asset?.meta.photo) {
        const url = this.register(asset),
          entry = this.byUrl.get(url)!;
        entry.mainPhotos ??= new Map<string, Set<string>>();
        if (!entry.mainPhotos.has(asset.file)) entry.mainPhotos.set(asset.file, new Set<string>());
        entry.mainPhotos.get(asset.file)!.add((value as { id: string }).id);
      }
    }
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.keys(value).map((k): [string, unknown] => {
          const context = childContext(value, k, literal),
            a = lazy.property(value, k);
          return [k, a?.meta.photo && photoContext(...context) ? this.register(a) : this.project((value as Fields)[k], ...context)];
        })
      );
    return value;
  }
  original(entry: Entry): string {
    const value = entry.source
      ? entry.source.read()
      : entry.staged
        ? fs.readFileSync(entry.staged, 'utf8')
        : entry.value!;
    if (lazy.digest(value) !== entry.meta.hash) throw Error('Photograph integrity check failed.');
    return value;
  }
  expand(value: unknown, key?: unknown, literal = false): unknown {
    if (photoContext(key, literal) && typeof value === 'string' && value.startsWith('paddock-media:')) {
      const e = this.byUrl.get(value);
      if (!e) throw Error('This photograph reference expired. Reopen the page and try again.');
      return this.original(e);
    }
    if (Array.isArray(value)) return value.map((v): unknown => this.expand(v, key, literal));
    if (value && typeof value === 'object') {
      const out: Fields = {};
      for (const k of Object.keys(value)) {
        const context = childContext(value, k, literal),
          v = (value as Fields)[k],
          // false or undefined when it is not an issued photograph
          e = (photoContext(...context) && typeof v === 'string' && this.byUrl.get(v)) as Entry | undefined;
        if (e?.source) lazy.attach(out, k, e.source);
        else
          Object.defineProperty(out, k, {
            enumerable: true,
            writable: true,
            configurable: true,
            value: this.expand(v, ...context)
          });
      }
      return out;
    }
    return value;
  }
  lookup(url: string) {
    let p;
    try {
      p = new URL(url);
    } catch {
      return null;
    }
    if (
      p.protocol !== 'paddock-media:' ||
      p.host !== 'image' ||
      p.username ||
      p.password ||
      p.port ||
      p.hash ||
      (p.search && p.search !== '?thumbnail=1')
    )
      return null;
    const entry = this.byUrl.get(p.protocol + '//' + p.host + p.pathname);
    return entry ? { entry, thumbnail: !!p.search } : null;
  }
  response(url: string) {
    const found = this.lookup(url);
    if (!found) return null;
    found.entry.touched = this.clock();
    const data = this.original(found.entry),
      comma = data.indexOf(',');
    return {
      mime: found.entry.meta.mime,
      bytes: Buffer.from(data.slice(comma + 1), 'base64'),
      thumbnail: found.thumbnail
    };
  }
  async responseAsync(url: string) {
    const found = this.lookup(url);
    if (!found) return null;
    const e = found.entry;
    e.touched = this.clock();
    if (!e.source && !e.staged) return this.response(url);
    if (!this.reader) {
      const { Writer }: import('./sqlite-writer.cjs').SqliteWriterApi = require('./sqlite-writer.cjs'),
        { Worker }: typeof import('node:worker_threads') = require('node:worker_threads');
      this.reader = new Writer(
        () => new Worker(require('./worker-file.cjs').workerFile(__dirname, 'media-reader.cjs'))
      );
    }
    const value = await this.reader.write(e.staged || e.source!.file, { hash: e.meta.hash, staged: !!e.staged }, null);
    return { ...value, thumbnail: found.thumbnail };
  }
  retain(roots: unknown[]) {
    const live = new Set<string>();
    const visit = (value: unknown, key?: unknown, literal = false) => {
      const deferred = require('./deferred-store.cjs').state(value);
      if (deferred) {
        const entries = [...this.byUrl].filter(([, e]) => e.source?.file === deferred.file),
          hashes = new Set<string>(deferred.liveHashes(entries.map(([, e]) => e.meta.hash)));
        for (const [url, e] of entries) if (hashes.has(e.meta.hash)) live.add(url);
        return;
      }
      if (photoContext(key, literal) && typeof value === 'string' && value.startsWith('data:image/')) {
        const u = this.byHash.get(lazy.digest(value));
        if (u) live.add(u);
        return;
      }
      if (Array.isArray(value)) {
        for (const v of value) visit(v, key, literal);
        return;
      }
      if (value && typeof value === 'object')
        for (const k of Object.keys(value)) {
          const context = childContext(value, k, literal),
            a = lazy.property(value, k);
          if (a) {
            const u = this.byHash.get(a.meta.hash);
            if (u && photoContext(...context)) live.add(u);
          } else visit((value as Fields)[k], ...context);
        }
    };
    for (const root of roots) visit(root);
    for (const [url, e] of this.byUrl)
      if (!live.has(url) && !this.lease?.has(url) && this.clock() - e.touched >= this.grace) {
        this.removeStage(e);
        this.byUrl.delete(url);
        this.byHash.delete(e.meta.hash);
      }
    for (const [file, bytes] of this.retired)
      try {
        fs.unlinkSync(file);
        this.stagedBytes -= bytes;
        this.retired.delete(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          this.stagedBytes -= bytes;
          this.retired.delete(file);
        }
      }
  }
  stats() {
    return { entries: this.byUrl.size, leased: this.lease?.size || 0, stagedBytes: this.stagedBytes };
  }
}
const api = { RendererMedia };
module.exports = api;
export type MediaRegistryApi = typeof api;
