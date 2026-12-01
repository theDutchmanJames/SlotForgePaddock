// Types for the tests (session any-tests-a): the Electron smoke steps' shared context and the
// instances of src classes the tests build. Type-only; nothing here exists at run time.

/** A collection store (src/store.cjs Store). */
export type Store = InstanceType<import('../src/store.cjs').StoreApi['Store']>;
/** The LAN service (src/network.cjs Network). */
export type Network = InstanceType<import('../src/network.cjs').NetworkApi['Network']>;
/** The registry of media the interface shows (src/renderer-media.cjs). */
export type RendererMedia = InstanceType<import('../src/renderer-media.cjs').RendererMediaApi['RendererMedia']>;
export type PicturePreviews = InstanceType<import('../src/catalogue-picture-previews.cjs').CataloguePicturePreviewsApi['PicturePreviews']>;
export type AssemblyPhotoDecoder = InstanceType<import('../src/assembly-photo-decoder.cjs').AssemblyPhotoDecoderApi['AssemblyPhotoDecoder']>;
export type SpreadsheetImports = InstanceType<import('../src/spreadsheet-import.cjs').SpreadsheetImportApi['SpreadsheetImports']>;

/** The services src/main-process.cjs hands to tests/smoke.cjs. */
export interface SmokeServices {
  picturePreviews?: PicturePreviews;
  assemblyPhotoDecoder?: AssemblyPhotoDecoder;
  spreadsheetImports?: SpreadsheetImports;
}

/**
 * Runs code in the interface window (webContents.executeJavaScript) and returns its result: a
 * value from the page, typed by the caller.
 */
export type RunInPage = <T = unknown>(code: string) => Promise<T>;

/** What tests/smoke.cjs passes each smoke step; each step destructures the parts it uses. */
export interface SmokeContext {
  win: import('electron').BrowserWindow;
  store: Store;
  network: Network;
  media: RendererMedia;
  /** Runs code in the interface. */
  js: RunInPage;
  /** Waits until the page expression is truthy. */
  wait: (condition: string) => Promise<void>;
  /** Waits for the element, clicks it and waits for the interface to settle. */
  click: (selector: string) => Promise<void>;
  /** Types the values into the named form fields. */
  fill: (values: Record<string, string | number | boolean>) => Promise<unknown>;
  /** Submits the open dialog form and waits for the dialog to close. */
  submit: () => Promise<void>;
  /** The folder for screenshots and results (.qa). */
  qa: string;
  /** Electron's dialog module, which steps replace with canned answers. */
  dialog: typeof import('electron').dialog;
  /** Renderer errors collected so far. */
  errors: string[];
  service: PicturePreviews | SpreadsheetImports;
  reviewOnly: boolean;
}

/** A smoke step: given the context, runs its checks and returns their descriptions. */
export type SmokeStep = (context: Partial<SmokeContext>) => Promise<string[]>;

type CatalogueImportApi = import('../src/catalogue-import.cjs').CatalogueImportApi;
type Kit = import('../src/catalogue-import.cjs').Kit;
/**
 * src/catalogue-import.cjs as the tests read it. kit() always fills researchChecklists, pricing and
 * groupCoverage, though its Kit type marks them optional (cross-session fix listed).
 */
export type CatalogueImport = Omit<CatalogueImportApi, 'kit'> & {
  kit(
    groupId?: unknown,
    selectedCurrency?: unknown
  ): Kit & { reference: Required<Pick<Kit['reference'], 'researchChecklists' | 'pricing' | 'groupCoverage'>> };
};
