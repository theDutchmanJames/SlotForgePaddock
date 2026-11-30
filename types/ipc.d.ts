// The bridge between the interface and the main process: what src/preload.cjs exposes as
// window.slotforge, and what each ipcMain handler in src/main.cjs answers.
import type { MutateAction, MutatePayload, PlanAction } from './mutate.js';

/** Every answer from an ipcMain handler wrapped by reply() in src/main.cjs. */
export type Reply<T = any> =
  | { ok: true; value: T }
  | { ok?: undefined; error: string; code?: string; definiteRejection: boolean };

/** What the interface knows about the collection it shows; the main process refuses stale requests. */
export interface Known {
  databaseId: string;
  revision: number;
  dataPath: string;
  /** The page view to refresh after a save (see types/view.d.ts). */
  queryView?: Record<string, unknown>;
  /** Identifies a save so a retry after a lost answer is not applied twice. */
  commandId?: string;
  epoch?: string;
}

/** A change pushed by the main process (sf:changed). */
export interface Change {
  kind: string;
  [key: string]: unknown;
}

type Unsubscribe = () => void;

/** window.slotforge (src/preload.cjs). */
export interface SlotforgeBridge {
  startupReady(): void;
  /** One of 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75 or 2; anything else throws. */
  setZoom(factor: number): void;
  mediaLease(active: boolean): void;

  read(known: Known | null): Promise<Reply>;
  query(operation: string, payload?: Record<string, unknown>): Promise<Reply>;
  mutate<A extends MutateAction>(action: A, payload: MutatePayload<A>, known?: Known): Promise<Reply>;
  plan(action: PlanAction, payload?: Record<string, unknown>): Promise<Reply>;
  file(action: string, payload?: Record<string, unknown>, known?: Partial<Known>): Promise<Reply>;
  cancelFile(id: string): Promise<Reply>;
  search(query: string): Promise<Reply>;
  carSearch(fields: Record<string, unknown>): Promise<Reply>;
  carMerge(payload: Record<string, unknown>): Promise<Reply>;
  historyImport(payload: Record<string, unknown>): Promise<Reply>;
  timingCollectionReview(payload: Record<string, unknown>): Promise<Reply>;
  historyView(payload: Record<string, unknown>): Promise<Reply>;
  club(action: string, payload?: Record<string, unknown>): Promise<Reply>;
  quickLinks(action: string, payload?: Record<string, unknown>): Promise<Reply>;
  autoBackup(action: string, payload?: Record<string, unknown>): Promise<Reply>;
  updateCheck(action: string, payload?: Record<string, unknown>): Promise<Reply>;
  portal(action: string, payload?: Record<string, unknown>): Promise<Reply>;
  network(action: string, payload?: Record<string, unknown>): Promise<Reply>;

  // Background image work done in the interface on behalf of the main process.
  thumbnailResult(id: string, result: unknown): void;
  onThumbnail(callback: (job: any) => void): void;
  onAssemblyPhoto(callback: (job: any) => void): void;
  onAssemblyPhotoCancel(callback: (id: string) => void): void;
  assemblyPhotoResult(id: string, result: unknown): void;
  sharedThumbnailReady(): void;
  sharedThumbnailFailed(): void;
  sharedThumbnailResult(id: string, result: unknown): void;
  onSharedThumbnail(callback: (job: any) => void): void;

  // Notifications from the main process. The ones that return a function stop listening when called.
  onFileProgress(callback: (value: any) => void): void;
  onUpdateCheck(callback: () => void): Unsubscribe;
  onAutoBackup(callback: () => void): Unsubscribe;
  onOpenCar(callback: (value: any) => void): Unsubscribe;
  onNetwork(callback: (value: any) => void): Unsubscribe;
  onChange(callback: (change: Change) => void): Unsubscribe;
}
