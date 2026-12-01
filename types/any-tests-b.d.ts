// Types for the unit tests p–z and the scripts (session any-tests-b): the test support modules that do
// not export their own types, and shapes the tests share.

/** tests/support/temp-dir.cts: a new folder under .qa, named from the prefix */
export type TempDir = (prefix: string) => string;
/** tests/support/thumbnail-images.cts: a w×h PNG data URL filled with one byte value */
export type Png = (w: number, h: number, colour: number) => string;
/** tests/support/renderer-source.cts: an interface script's source, by file name */
export type RendererSource = (name: string) => string;
/** tests/support/test-totals.cts: the totals node --test prints */
export type TestTotals = (output: string) => Record<string, number>;

/** node:test's per-test context (the `t` of a test or `fixture(t)`) */
export type TestContext = import('node:test').TestContext;
/** an open Paddock store (src/store.cts) */
export type Store = InstanceType<import('../src/store.cjs').StoreApi['Store']>;
/** a store opened on a file (new Store(file) or Store.open(file)): its file is known to be set */
export type FileStore = Store & { file: string };
/** what the tests' assert.throws/rejects predicates look at: an Error with Paddock's codes */
export type CodedError = Error & { code?: string; apiCode?: string; status?: number; statusCode?: number; details?: unknown };
/** a loose record a test builds or reads back (fixtures, deliberately invalid input) */
export type Loose = Record<string, unknown>;

/** a Timing session as Timing sends it, and a withdrawal (from src's typed module) */
type TimingActive = import('./any-src-services.js').TimingActive;
type TimingWithdrawal = import('./any-src-services.js').TimingWithdrawal;
/**
 * tests/support/timing-fixtures.cjs's fixtures, with their sessions typed as Timing sends them. The support
 * file is plain JavaScript that SlotForge Timing also loads, so it stays untyped; its inferred types widen
 * `state` and the other literals to string. Cast its require once: `require('./support/timing-fixtures.cjs') as TimingFixturesApi`.
 */
export type TimingFixtures = Omit<
  ReturnType<typeof import('../tests/support/timing-fixtures.cjs')['fixtures']>,
  'normal' | 'multi' | 'endurance' | 'correction' | 'withdrawal'
> & { normal: TimingActive; multi: TimingActive; endurance: TimingActive; correction: TimingActive; withdrawal: TimingWithdrawal };
export type TimingFixturesApi = { fixtures(store?: Store): TimingFixtures };
