// Save actions (Store.mutate, channel sf:mutate) and read-only previews (Store.plan, channel sf:plan).
// The name lists are kept complete by tests/types-contract.test.cjs: every action the store handles
// is listed, and every action the interface sends is a listed one.
import type { CustomFieldType, CarSection, CarFields, Collection } from './domain.js';

export type MutateAction =
  | 'assembly.create'
  | 'assembly.dismantle'
  | 'assembly.install'
  | 'assembly.photo'
  | 'assembly.remove'
  | 'assembly.replace'
  | 'build.create'
  | 'build.draft.delete'
  | 'build.draft.save'
  | 'car.archive'
  | 'car.bulk'
  | 'car.delete'
  | 'car.duplicate'
  | 'car.favourite'
  | 'car.purchase'
  | 'car.save'
  | 'catalogue.apply'
  | 'catalogue.picture'
  | 'choice.add'
  | 'choice.rename'
  | 'columns.save'
  | 'custom.add'
  | 'custom.delete'
  | 'custom.edit'
  | 'custom.move'
  | 'document.add'
  | 'document.remove'
  | 'guide.add'
  | 'guide.edit'
  | 'guide.remove'
  | 'job.cancel'
  | 'job.complete'
  | 'job.edit'
  | 'job.fit'
  | 'job.note'
  | 'job.remove'
  | 'job.setting'
  | 'job.shopping'
  | 'job.start'
  | 'part.appearance'
  | 'part.delete'
  | 'part.deleteMany'
  | 'part.install'
  | 'part.remove'
  | 'part.save'
  | 'planning.checklist.delete'
  | 'planning.checklist.done'
  | 'planning.checklist.edit'
  | 'planning.checklist.restore'
  | 'planning.delivery.receive'
  | 'planning.focus'
  | 'planning.job.check'
  | 'planning.job.photo'
  | 'planning.job.photo.remove'
  | 'planning.job.save'
  | 'planning.list.save'
  | 'planning.order.cancel'
  | 'planning.order.place'
  | 'planning.receipt.correct'
  | 'planning.receive'
  | 'planning.shelf.remove'
  | 'planning.shelf.save'
  | 'planning.shopping.add'
  | 'planning.shopping.applyRequirements'
  | 'planning.shopping.edit'
  | 'planning.shopping.migrate'
  | 'planning.shopping.reconcile'
  | 'planning.shopping.remove'
  | 'rebuild.start'
  | 'settings.save'
  | 'setup.apply'
  | 'setup.save'
  | 'submission.add'
  | 'submission.cancelLocal'
  | 'submission.review'
  | 'supply.archive'
  | 'supply.delete'
  | 'supply.save'
  | 'test.add'
  | 'view.delete'
  | 'view.save'
  | 'work.add';

export type PlanAction =
  | 'assembly.photo'
  | 'build.draft'
  | 'build.preview'
  | 'bulk.preview'
  | 'car.compare'
  | 'car.delete'
  | 'catalogue.preview'
  | 'catalogue.selection'
  | 'choice.preview'
  | 'choices.catalogue'
  | 'custom.usage'
  | 'database.reset'
  | 'job.view'
  | 'part.delete'
  | 'part.deleteMany'
  | 'rebuild.context'
  | 'rebuild.draft'
  | 'setup.options'
  | 'setup.preview'
  | 'setup.suggest';

/** What a car save may send: any car fields; technical, factory, custom and history merge into the car. */
export type CarData = Partial<CarFields>;

/**
 * Payloads checked field by field. Actions not listed here still take an object; their payloads
 * get exact types as the files that send them are converted.
 */
export interface MutatePayloads {
  /** Without `id` a new car is added; with `id` that car is updated, if it is still at `revision`. */
  'car.save':
    | { id?: undefined; data: CarData; stockOverrides?: string[] }
    | { id: string; revision: number; data: CarData; stockOverrides?: string[] };
  'car.delete': { id: string; revision: number; confirmed: true; confirmName: string };
  'car.favourite': { id: string; revision: number; value: boolean };
  'car.archive': { id: string; revision: number };
  'custom.add': { label: string; type: CustomFieldType; group?: CarSection | '' };
  'custom.edit': { id: string; label: string; type?: CustomFieldType; group?: CarSection | '' };
  'custom.move': { id: string; direction: 'up' | 'down' };
  'custom.delete': { id: string; revision: number; confirmed: true };
}
export type MutatePayload<A extends MutateAction> = A extends keyof MutatePayloads
  ? MutatePayloads[A]
  : Record<string, unknown>;

/** What a save answers in MutateResponse.result: the id of the record it added or changed. Other actions: unknown. */
export interface MutateResults {
  'car.save': string;
  'car.purchase': string;
  'car.favourite': string;
  'car.duplicate': string;
  'part.save': string;
  'part.appearance': string;
  'document.add': string;
  'setup.save': string;
  'submission.add': string;
}
export type MutateResult<A extends MutateAction> = A extends keyof MutateResults ? MutateResults[A] : unknown;

/** What Store.mutate returns. */
export interface MutateResponse<R = unknown> {
  result: R;
  data: Collection;
  /** Collection details; missing when a car package was already submitted ('duplicate'). */
  collection?: Record<string, unknown>;
}
