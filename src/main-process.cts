require('./typescript-dev.cjs'); // Development: load converted .cts files (see that file).
import type { BackupJobProgress, StoreInstance } from '../types/any-src-services.js';
import type { Car, Collection, Document as CollectionDocument, Installation, Part } from '../types/domain.js';
type IpcMainEvent = import('electron').IpcMainEvent;
type IpcMainInvokeEvent = import('electron').IpcMainInvokeEvent;
// The services this file starts. Declared without `undefined` where they are created during startup,
// before any window or request can use them; the optional ones are checked where they are used.
let assemblyPhotoDecoder: InstanceType<
    import('./assembly-photo-decoder.cjs').AssemblyPhotoDecoderApi['AssemblyPhotoDecoder']
  >,
  picturePreviews: InstanceType<import('./catalogue-picture-previews.cjs').CataloguePicturePreviewsApi['PicturePreviews']>,
  picturePreviewError: string,
  spreadsheetImports: InstanceType<import('./spreadsheet-import.cjs').SpreadsheetImportApi['SpreadsheetImports']>;
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  nativeImage,
  shell,
  protocol,
  Tray,
  Menu,
  powerMonitor,
  net,
  session
}: typeof import('electron') = require('electron');
const fs: typeof import('node:fs') = require('node:fs');
const path: typeof import('node:path') = require('node:path');
const applicationFrame: import('./application-frame.cjs').ApplicationFrame = require('./application-frame.cjs');
const { Store, migrate }: import('./store.cjs').StoreApi = require('./store.cjs');
const { Network }: import('./network.cjs').NetworkApi = require('./network.cjs');
const { Club }: import('./club.cjs').ClubApi = require('./club.cjs');
const transfer: InstanceType<import('./snapshot-transfer.cjs').SnapshotTransferApi['SnapshotTransfer']> = new (require(
  './snapshot-transfer.cjs'
).SnapshotTransfer)();
const media: InstanceType<import('./renderer-media.cjs').RendererMediaApi['RendererMedia']> = new (require(
  './renderer-media.cjs'
).RendererMedia)();
protocol.registerSchemesAsPrivileged([{ scheme: 'paddock-media', privileges: { standard: true, secure: true } }]);
const { readJSON, exportJSON, exportBytes }: import('./files.cjs').FilesApi = require('./files.cjs');
const { timingPackage }: import('./timing-import.cjs').TimingImportApi = require('./timing-import.cjs');
const { timingExport }: import('./timing-export.cjs').TimingExport = require('./timing-export.cjs');
const catalogueImport: import('./catalogue-import.cjs').CatalogueImportApi = require('./catalogue-import.cjs');
/** The research templates in renderer/ as this file uses them (interface scripts without exported types). */
interface ResearchModel {
  /** The template to fill in for a car. */
  kit(database: unknown, car: unknown): unknown;
  /** Checks a completed template against the car it was made for. */
  preview(input: unknown, target: unknown, car?: unknown): { [key: string]: unknown };
}
const historyResearch: ResearchModel = require('../renderer/history-research-model.js');
const historyWeb: import('./history-web.cjs').HistoryWeb = require('./history-web.cjs');
let historyWebBusy = false,
  restoring = false;
const { TYPES, readDocument, validateDocument }: import('./documents.cjs').DocumentsApi = require('./documents.cjs');
const reports: import('./reports.cjs').ReportsApi = require('./reports.cjs');
/** Copies of documents opened in an external viewer, removed at quit. */
const temporaryDocuments: { directory: string; file: string }[] = [];
let pendingCarLink = process.argv.map(reports.parseLink).find(Boolean) || null;
function acceptCarLink(value: string) {
  const target = reports.parseLink(value);
  if (!target) return;
  pendingCarLink = target;
  if (win && !win.isDestroyed() && store && rendererReady && !win.webContents.isLoadingMainFrame()) {
    if (!startupFeedback) backgroundMode?.open();
    win.webContents.send('sf:open-car', target);
    pendingCarLink = null;
  }
}
app.on('open-url', (event, url) => {
  event.preventDefault();
  acceptCarLink(url);
});
// Keep the established profile path (including a launcher override) when changing the visible app name.
const existingUserData = app.getPath('userData');
app.setName('SlotForge Paddock');
app.setPath('userData', existingUserData);
const sharedSmokeArg = !app.isPackaged && process.argv.find(v => v.startsWith('--shared-folder-smoke='));
const sharedSmoke = sharedSmokeArg ? path.resolve(sharedSmokeArg.slice('--shared-folder-smoke='.length)) : null;
if (sharedSmoke && !sharedSmoke.startsWith(path.resolve(__dirname, '..', '.qa') + path.sep))
  throw Error('Shared-library tests require an isolated .qa folder.');
const smoke = !app.isPackaged && (process.argv.includes('--smoke') || !!sharedSmoke);
if (sharedSmoke) app.setPath('userData', path.join(sharedSmoke, 'paddock-profile'));
else if (smoke) app.setPath('userData', path.join(__dirname, '..', '.qa', 'profile'));
else if (!app.isPackaged && process.argv.includes('--test-collection')) {
  const profile = path.join(__dirname, '..', '.qa', 'test-collection');
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}
const launcherModule: import('./local-library-launcher.cjs').LocalLibraryLauncherApi = require('./local-library-launcher.cjs');
const launchCommand = launcherModule.command({ packaged: app.isPackaged, appPath: path.join(__dirname, '..') });
let libraryStartup = null,
  libraryStartupError = null;
try {
  libraryStartup = launcherModule.readStart(process.argv, {
    folder: require('./local-library.cjs').directory(),
    command: launchCommand
  });
  if (libraryStartup) app.setPath('userData', libraryStartup.profile);
} catch (e) {
  libraryStartupError = e;
}
const ownsInstance = !libraryStartupError && app.requestSingleInstanceLock();
const quickLinks: InstanceType<import('./quick-links.cjs').QuickLinksApi['QuickLinks']> = new (require(
  './quick-links.cjs'
).QuickLinks)(app.getPath('userData'), {
  openExternal: (url: string) => shell.openExternal(url)
});
if (libraryStartupError) {
  console.error('The registered local library could not be started. Open Paddock normally to check its registration.');
  app.exit(1);
} else if (!ownsInstance) app.quit();
let sharedObserver: ReturnType<import('./shared-library-observer.cjs').SharedLibraryObserverApi['observe']> | undefined,
  sharedRoot: string | undefined,
  libraryMoveResult: Awaited<ReturnType<import('./shared-library-move.cjs').SharedLibraryMoveApi['runPending']>> | null =
    null,
  autoBackup: InstanceType<import('./auto-backup.cjs').AutoBackupApi['AutoBackup']>,
  autoBackupTimer: NodeJS.Timeout,
  updateCheck: InstanceType<import('./update-check.cjs').UpdateCheckApi['UpdateCheck']>,
  updateTimer: NodeJS.Timeout;
// The user is working in Paddock right now: its window has focus and there was recent input.
function userActive() {
  return !!win && !win.isDestroyed() && win.isFocused() && powerMonitor.getSystemIdleTime() < 30;
}
/** The race-result notices, or a stand-in that explains why they could not be opened. */
type ResultInbox =
  | InstanceType<import('./result-inbox.cjs').ResultInboxApi['ResultInbox']>
  | { file: string; read: () => { total: number; error: string }; seen: () => never; close: () => void };
type StartupFeedback = import('./startup-feedback.cjs').StartupFeedbackApi;
let win: import('electron').BrowserWindow,
  store: StoreInstance,
  network: InstanceType<import('./network.cjs').NetworkApi['Network']>,
  club: InstanceType<import('./club.cjs').ClubApi['Club']>,
  portal: InstanceType<import('./paddock-portal.cjs').PaddockPortalApi['PaddockPortal']>,
  localLibrary: InstanceType<import('./local-library.cjs').LocalLibraryApi['LocalLibrary']>,
  backgroundMode: InstanceType<import('./background-mode.cjs').BackgroundModeApi['BackgroundMode']>,
  resultInbox: ResultInbox,
  networkTimer: NodeJS.Timeout,
  rendererReady = false,
  startupFeedback: ReturnType<StartupFeedback['create']> | null,
  startupPage: ReturnType<StartupFeedback['waitForPage']>,
  startupClosing = false;
const ipcWork: InstanceType<import('./work-gate.cjs').WorkGateApi['WorkGate']> = new (require('./work-gate.cjs').WorkGate)();
const backupJobs: InstanceType<import('./backup-jobs.cjs').BackupJobsApi['BackupJobs']> = new (require(
  './backup-jobs.cjs'
).BackupJobs)((value: BackupJobProgress) => {
  if (win && !win.isDestroyed()) win.webContents.send('sf:file-progress', value);
});
// The window's files. The packaged app runs from app/, where the interface and the preload are plain
// JavaScript. A development run builds app/ first (only changed files are written) and loads the
// interface, its workers and the preload from there, so they are the files the packaged app runs.
const shipped: string = app.isPackaged ? path.join(__dirname, '..') : require('../scripts/build-app.cjs').dev();
const entry = path.join(shipped, 'renderer', 'index.html');
const entryURL = applicationFrame.fileURL(entry);
const sharedEncoder: InstanceType<
  import('./shared-thumbnail-encoder.cjs').SharedThumbnailEncoderApi['SharedThumbnailEncoder']
> = new (require('./shared-thumbnail-encoder.cjs').SharedThumbnailEncoder)({
  getWindow: () => win,
  url: entryURL
});
const sharedPreviews: InstanceType<import('./paddock-thumbnails.cjs').PaddockThumbnailsApi['PaddockThumbnails']> = new (require(
  './paddock-thumbnails.cjs'
).PaddockThumbnails)({
  getStore: () => store,
  available: () => !!sharedRoot && !!store && club?.store === store && !restoring && !startupClosing,
  encoder: sharedEncoder,
  open: () =>
    require('../packages/shared-library/index.cjs').open({
      application: 'SlotForge Paddock',
      installationId: 'paddock-desktop',
      sharedRoot,
      legacyProfiles: [],
      thumbnailEncoder: (source: Parameters<typeof sharedEncoder.encode>[0]) => sharedEncoder.encode(source)
    })
});
const thumbnails: InstanceType<import('./thumbnail-cache.cjs').ThumbnailCacheApi['ThumbnailCache']> = new (require(
  './thumbnail-cache.cjs'
).ThumbnailCache)(
  (job: unknown) => {
    if (win && !win.isDestroyed()) win.webContents.send('sf:thumbnail', job);
  },
  (url: string) => media.responseAsync(url)
);
function mediaSweep() {
  media.retain([store?.data, club?.loadedCache?.data, network?.cached, ...transfer.history.map((x: { data: unknown }) => x.data)]);
}
function trustedFrame(event: IpcMainEvent | IpcMainInvokeEvent) {
  return applicationFrame.owns(win, event, entryURL);
}
// An automatic backup gives way to the user: a request made while someone is using Paddock
// stops it first. Background requests while nobody is using it simply wait for the backup.
// A backup the user started with "Back up now" is never stopped this way (see AutoBackup.yield).
let userRequests = 0;
function reply(fn: (...args: any[]) => unknown) { // any: untrusted IPC payload
  return async (event: IpcMainInvokeEvent, ...args: unknown[]) => {
    let value: unknown;
    userRequests++;
    try {
      try {
        return await ipcWork.run(async () => {
          if (!trustedFrame(event)) return { error: 'Unauthorised application frame.' };
          if (autoBackup?.running && userActive()) await autoBackup.yield();
          if (sharedObserver && !restoring) await sharedObserver.refresh();
          value = await fn(...(media.expand(args) as unknown[]));
          return { ok: true, value: media.project(value) };
        });
      } finally {
        userRequests--;
      }
    } catch (e) {
      return {
        error: (e as Error).message,
        code: (value as { commandId?: unknown } | null | undefined)?.commandId
          ? 'WRITE_UNCERTAIN'
          : (e as NodeJS.ErrnoException).code,
        definiteRejection: (e as { definiteRejection?: unknown }).definiteRejection === true
      };
    }
  };
}
// Report photos for the PDF: originals are often several MB, far more than print needs. Each photo is shrunk
// once (about 1000 px wide for cards and sheets, 320 px for inventory thumbnails) and remembered by its hash.
const reportPhotos = new Map<string, string>();
function reportPhoto(c: { picture?: string }, size: string) {
  const a = require('./lazy-assets.cjs').property(c, 'picture'),
    width = size === 'thumb' ? 320 : 1000,
    key = a ? a.meta.hash + ':' + width : null;
  if (key && reportPhotos.has(key)) return reportPhotos.get(key);
  const original = a ? a.read() : c.picture || '';
  if (!original) return '';
  let small = original;
  try {
    const image = nativeImage.createFromDataURL(original);
    if (!image.isEmpty()) {
      const sized = image.getSize().width > width ? image.resize({ width, quality: 'good' }) : image;
      // PNG stays PNG so transparent areas do not turn black.
      small = original.startsWith('data:image/png')
        ? 'data:image/png;base64,' + sized.toPNG().toString('base64')
        : 'data:image/jpeg;base64,' + sized.toJPEG(85).toString('base64');
      if (small.length > original.length) small = original;
    }
  } catch {
    small = original;
  }
  if (key) {
    if (reportPhotos.size >= 400) reportPhotos.delete(reportPhotos.keys().next().value!);
    reportPhotos.set(key, small);
  }
  return small;
}
// Reports read only what they print (the chosen cars, the setup, fitted parts) instead of loading the whole
// collection; the first report after start used to take seconds on a large catalogue.
async function reportData(p: any) { // any: untrusted IPC payload
  await store.whenIdle();
  const { Reader }: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
    { relatedIds }: import('./page-query.cjs').PageQueryApi = require('./page-query.cjs');
  let r: InstanceType<typeof Reader>;
  try {
    r = new Reader(store.file!);
  } catch {
    return store.snapshot(); // a collection that cannot be read directly yet
  }
  try {
    const ids = Array.isArray(p.ids)
        ? p.ids.filter((id: unknown) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id))
        : [],
      cars = ids.map((id: string) => r.one('cars', id)).filter(Boolean),
      setup =
        typeof p.setupId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(p.setupId) ? r.one('setups', p.setupId) : null,
      installations =
        p.kind === 'setup' && !p.setupId
          ? cars
              .flatMap((c: { id: string }) =>
                relatedIds(r, 'installations', c.id, { active: true }).map((id: string) => r.one('installations', id))
              )
              .filter(Boolean)
          : [],
      parts = [...new Set<string>(installations.map((i: { partId: string }) => i.partId).filter(Boolean))]
        .map(id => r.one('parts', id))
        .filter(Boolean);
    // Only the parts of the collection a report reads (src/reports.cjs render()).
    return {
      id: r.id,
      revision: r.revision,
      settings: r.scalar('settings') || {},
      cars,
      setups: setup ? [setup] : [],
      installations,
      parts
    } as Collection;
  } finally {
    r.close();
  }
}
// The PDF window gets its own in-memory session that serves only the report being printed.
let reportPrintPage: string | null = null,
  reportPrintSession: import('electron').Session | null = null;
function reportSession() {
  if (!reportPrintSession) {
    reportPrintSession = session.fromPartition('paddock-report-print');
    reportPrintSession.protocol.handle('paddock-report', () =>
      reportPrintPage === null
        ? new Response(null, { status: 404 })
        : new Response(reportPrintPage, { headers: { 'content-type': 'text/html; charset=utf-8' } })
    );
  }
  return reportPrintSession;
}
async function files(action: string, p: any = {}) { // any: untrusted IPC payload
  if (action === 'library.move-choose' || action === 'library.move-request') {
    // Always the personal shared library, even while a Dealership copy is selected.
    // Set at startup to library-status.cjs libraryStatus() for this store.
    const status = network.sharedFileStatus!() as ReturnType<import('./library-status.cjs').LibraryStatus['libraryStatus']>;
    if (!status.shared || !status.file) throw Error('This session is not using the shared local library.');
    const M: import('./shared-library-move.cjs').SharedLibraryMoveApi = require('./shared-library-move.cjs'),
      appFolder = app.isPackaged
        ? process.platform === 'darwin'
          ? path.resolve(process.execPath, '..', '..', '..')
          : path.dirname(process.execPath)
        : null,
      check = (folder: string) => M.inspect(folder, { file: status.file, appFolder });
    if (action === 'library.move-choose') {
      const r = await dialog.showOpenDialog(win, {
        title: 'Choose a new folder for the shared library',
        defaultPath: path.dirname(status.file),
        properties: ['openDirectory', 'createDirectory', 'promptToCreate']
      });
      if (r.canceled || !r.filePaths[0]) return null;
      return check(r.filePaths[0]);
    }
    // A pending submission would stop the quit; resolve it first so the restart really happens.
    if (network.pending && !require('./submission-recovery.cjs').saved(network))
      throw Error(
        'A public car submission is still waiting. Resolve it in Settings → Database before moving the library.'
      );
    const info = check(p.folder);
    M.request(app.getPath('userData'), { folder: info.folder, file: status.file, databaseId: status.databaseId });
    // The move runs on the next start, before the library is opened. Reply first, then restart
    // (without one-off arguments such as car links or background-start flags).
    setTimeout(() => {
      const execPath = process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE;
      app.relaunch(
        execPath
          ? { execPath, args: [] }
          : { args: process.argv.slice(1).filter(a => !a.startsWith(launcherModule.PREFIX) && !reports.parseLink(a)) }
      );
      if (backgroundMode) backgroundMode.quit();
      else app.quit();
    }, 400);
    return { restarting: true, target: info.target };
  }
  const store: StoreInstance = club.store;
  if (action.startsWith('spreadsheet.')) {
    if (!spreadsheetImports) throw Error('Spreadsheet imports are not ready');
    if (action === 'spreadsheet.pick') {
      const collection = spreadsheetImports.active();
      const choice = await dialog.showOpenDialog(win, {
        title: 'Import cars from a spreadsheet',
        properties: ['openFile'],
        filters: [{ name: 'Car spreadsheets', extensions: ['csv', 'xlsx'] }]
      });
      if (choice.canceled) return null;
      require('./catalogue-picture-requests.cjs').identity(spreadsheetImports.active(), collection);
      return spreadsheetImports.pick(choice.filePaths[0]);
    }
    const id = p.id;
    if (action === 'spreadsheet.list') return spreadsheetImports.list();
    if (action === 'spreadsheet.view') return spreadsheetImports.view(id, p.offset || 0, p.filter || 'all');
    if (action === 'spreadsheet.configure') return spreadsheetImports.configure(id, p.config);
    if (action === 'spreadsheet.previewRows') return spreadsheetImports.previewRows(id, p.offset, p.token);
    if (action === 'spreadsheet.preview') return spreadsheetImports.preview(id);
    if (action === 'spreadsheet.bulk') return spreadsheetImports.bulk(id, p.select === true);
    if (action === 'spreadsheet.choose') return spreadsheetImports.choose(id, p.changes);
    if (action === 'spreadsheet.recheck') return spreadsheetImports.recheck(id, p.row);
    if (action === 'spreadsheet.detail') return spreadsheetImports.detail(id, p.row, p.choice);
    if (action === 'spreadsheet.start') return spreadsheetImports.start(id);
    if (action === 'spreadsheet.stop') {
      await spreadsheetImports.stop();
      return spreadsheetImports.view(id);
    }
    if (action === 'spreadsheet.discard') return spreadsheetImports.discard(id);
    throw Error('Unknown spreadsheet action');
  }
  const pictureJournalPath = path.join(app.getPath('userData'), 'catalogue-picture-requests.sqlite');
  const protectedFiles = [
    ...(spreadsheetImports ? ['', '-journal', '-wal', '-shm'].map(s => spreadsheetImports.file + s) : []),
    quickLinks.file,
    quickLinks.file + '.tmp',
    ...(picturePreviews?.protectedFiles() || []),
    pictureJournalPath,
    pictureJournalPath + '-journal',
    pictureJournalPath + '-wal',
    pictureJournalPath + '-shm',
    ...(sharedRoot
      ? [
          'library.json',
          'replacement.json',
          'relocation.json',
          'coordination.sqlite',
          'coordination.sqlite-journal',
          'coordination.sqlite-wal',
          'coordination.sqlite-shm'
        ].map(name => path.join(sharedRoot!, name))
      : []),
    ...(backgroundMode ? [backgroundMode.file] : []),
    ...(resultInbox
      ? [resultInbox.file, resultInbox.file + '-journal', resultInbox.file + '-wal', resultInbox.file + '-shm']
      : []),
    ...(localLibrary
      ? [
          ...(localLibrary.launcher ? [localLibrary.launcher.file] : []),
          localLibrary.file,
          localLibrary.settingsFile,
          localLibrary.settingsFile + '.tmp'
        ]
      : []),
    ...club.main.protectedFiles(),
    ...club.protectedFiles(),
    club.file,
    club.file + '.previous',
    club.file + '.tmp',
    ...Array.from(media.byUrl.values(), e => e.staged).filter(Boolean)
  ];
  if (action === 'database.reset')
    return require('./collection-reset.cjs').reset({ store, club, network, backupJobs, protectedFiles }, p);
  if (action === 'restore' && store.data.club)
    throw Error(
      'Shared club copies cannot restore or replace the official database. Use Connections to update the club copy.'
    );
  if (['slotcar.kit', 'slotcar.pick'].includes(action)) {
    const model: ResearchModel = require('../renderer/slotcar-research-model.js'),
      car = store.data.cars.find((c: Car) => c.id === p.carId);
    const unchanged = () => {
      if (
        club.store !== store ||
        store.data.id !== p.databaseId ||
        !car ||
        store.data.cars.find((c: Car) => c.id === p.carId)?.revision !== p.revision
      )
        throw Error('The car or collection changed. Reopen slotcar research.');
    };
    unchanged();
    if (action === 'slotcar.kit') {
      const content = model.kit(store.data, car),
        r = await dialog.showSaveDialog(win, {
          title: 'Save slotcar product research template',
          defaultPath: 'SlotForge-slotcar-research.json',
          filters: [{ name: 'Slotcar research JSON', extensions: ['json'] }]
        });
      if (r.canceled) return null;
      unchanged();
      return exportBytes(r.filePath, JSON.stringify(content, null, 2), protectedFiles);
    }
    const r = await dialog.showOpenDialog(win, {
      title: 'Review completed slotcar research',
      properties: ['openFile'],
      filters: [{ name: 'Slotcar research JSON', extensions: ['json'] }]
    });
    if (r.canceled) return null;
    unchanged();
    return {
      ...model.preview(readJSON(r.filePaths[0], 1024 * 1024), p, car),
      installedParts: store.data.installations
        .filter((i: Installation) => i.carId === p.carId && !i.removed)
        .map((i: Installation) => ({
          field: i.field,
          name: store.data.parts.find((p: Part) => p.id === i.partId)?.name || i.name,
          quantity: i.quantity,
          assembly: !!i.assemblyId
        }))
    };
  }
  if (action === 'history.source') {
    const url = require('./real-history.cjs').url(p.url);
    if (!url) throw Error('Missing source link.');
    await shell.openExternal(url);
    return { opened: true };
  }
  if (['history.kit', 'history.pick', 'history.web'].includes(action)) {
    const car = store.data.cars.find((c: Car) => c.id === p.carId);
    const unchanged = () => {
      if (
        club.store !== store ||
        store.data.id !== p.databaseId ||
        !car ||
        store.data.cars.find((c: Car) => c.id === p.carId)?.revision !== p.revision
      )
        throw Error('The car or collection changed. Reopen its research tools.');
    };
    unchanged();
    if (action === 'history.kit') {
      const content = historyResearch.kit(store.data, car),
        r = await dialog.showSaveDialog(win, {
          title: 'Save car research template for your AI',
          defaultPath: 'SlotForge-car-research.json',
          filters: [{ name: 'Research JSON', extensions: ['json'] }]
        });
      return r.canceled ? null : exportBytes(r.filePath, JSON.stringify(content, null, 2), protectedFiles);
    }
    let preview;
    if (action === 'history.pick') {
      const r = await dialog.showOpenDialog(win, {
        title: 'Review completed car research',
        properties: ['openFile'],
        filters: [{ name: 'Research JSON', extensions: ['json'] }]
      });
      if (r.canceled) return null;
      unchanged();
      preview = historyResearch.preview(readJSON(r.filePaths[0], 1024 * 1024), p);
    } else {
      if (historyWebBusy) throw Error('A webpage is already being read. Please wait.');
      historyWebBusy = true;
      try {
        preview = await historyWeb.read(p.url);
      } finally {
        historyWebBusy = false;
      }
      unchanged();
    }
    return preview;
  }
  if (action === 'report.preview') {
    // The preview shows the app's small cached thumbnails; no original photo is read.
    const r = reports.render(await reportData(p), p, {
      photo: (c: { picture?: string }) => {
        const a = require('./lazy-assets.cjs').property(c, 'picture');
        return a ? media.register(a) + '?thumbnail=1' : c.picture || '';
      }
    });
    return { title: r.title, body: r.body };
  }
  if (action === 'report.pdf') {
    const report = reports.render(await reportData(p), p, { photo: reportPhoto }),
      result = await dialog.showSaveDialog(win, {
        title: 'Save printable PDF',
        defaultPath: 'SlotForge-' + p.kind + '.pdf',
        filters: [{ name: 'PDF document', extensions: ['pdf'] }]
      });
    if (result.canceled) return null;
    const printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        session: reportSession(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false
      }
    });
    printWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    try {
      // Served from memory through a report-only channel: a data: address over 2 MB (photos, many sheets) fails.
      reportPrintPage = report.html;
      await printWindow.loadURL('paddock-report://report/');
      const bytes = await printWindow.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        preferCSSPageSize: true,
        displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate: report.footerTemplate
      });
      return exportBytes(result.filePath, bytes, protectedFiles);
    } finally {
      printWindow.destroy();
      reportPrintPage = null;
    }
  }

  if (action.startsWith('pictures.')) {
    const pictures: import('./catalogue-picture-requests.cjs').CataloguePictureRequestsApi = require('./catalogue-picture-requests.cjs'),
      journal = new pictures.Journal(app.getPath('userData'));
    if (action === 'pictures.browse') {
      const result = await pictures.run(store.file!, 'browse', p);
      // Products that already have a picture get it attached as a reference only (no photo bytes are read).
      // The window shows it through the usual cached thumbnail, made once per photo.
      if (result.rows.some(row => row.hasPicture)) {
        const { Reader }: import('./sqlite-query.cjs').SqliteQueryApi = require('./sqlite-query.cjs'),
          lazy: import('./lazy-assets.cjs').LazyAssetsApi = require('./lazy-assets.cjs'),
          reader = new Reader(store.file!);
        try {
          for (const row of result.rows.filter(row => row.hasPicture)) {
            const record = reader.one(row.kind === 'part' ? 'parts' : 'supplies', row.id);
            if (record && lazy.property(record, 'picture')) lazy.copyProperty(row, 'picture', record);
          }
        } catch {
          // A thumbnail is only a convenience: the list works without it.
        } finally {
          reader.close();
        }
      }
      return result;
    }
    if (action === 'pictures.select') return pictures.run(store.file!, 'select', p);
    const active = () =>
      // The open collection always has its database file.
      pictures.withReader(store as StoreInstance & { file: string }, (_r, a) => {
        if (club.store !== store) throw Error('The collection changed. Reopen Illustrated Catalogue.');
        pictures.identity(a, p.expected);
        return a;
      });
    if (action === 'pictures.requests') {
      const a = active();
      return { ...a, requests: journal.list() };
    }
    if (
      (action === 'pictures.discard' ||
        action === 'pictures.response.pick' ||
        action.startsWith('pictures.preview.')) &&
      !picturePreviews
    )
      throw Error('Picture previews are unavailable: ' + (picturePreviewError || 'not ready'));
    if (action === 'pictures.discard') {
      const a = active();
      return picturePreviews.batches!.discard(p.id, p.requestDatabaseId || a.databaseId);
    }
    if (action === 'pictures.response.pick') {
      active();
      const choice = await dialog.showOpenDialog(win, {
        title: 'Open completed catalogue picture files',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Picture response JSON', extensions: ['json'] }]
      });
      if (choice.canceled) return null;
      if (choice.filePaths.length > 100) throw Error('Choose up to 100 picture JSON files.');
      const inputs = [];
      let totalBytes = 0;
      for (const file of choice.filePaths) {
        try {
          inputs.push({
            name: path.basename(file),
            bytes: await require('./catalogue-picture-previews.cjs').readResponse(file)
          });
          totalBytes += inputs.at(-1)!.bytes.length;
          if (totalBytes > 16 * 1024 * 1024)
            throw Error('Selected picture JSON files exceed 16 MiB. Choose fewer files.');
        } catch (e) {
          throw Error(path.basename(file) + ': ' + (e as Error).message);
        }
      }
      active();
      return picturePreviews.batches!.importFiles(inputs);
    }
    if (action.startsWith('pictures.preview.')) {
      active();
      return picturePreviews.batches!.command(action.slice('pictures.preview.'.length), p.id, p);
    }
    if (action === 'pictures.export' || action === 'pictures.reexport') {
      const before = active(),
        journals =
          action === 'pictures.export' ? await pictures.run(store.file!, 'prepare', p) : [journal.get(p.id, before)];
      const choice = await dialog.showOpenDialog(win, {
        title: 'Choose a folder for your picture-request files',
        properties: ['openDirectory', 'createDirectory']
      });
      if (choice.canceled) return null;
      const after = active();
      if (action === 'pictures.export' && after.revision !== before.revision)
        throw Error('The collection changed while choosing a folder. Refresh the selection before exporting.');
      if (action === 'pictures.export') journal.save(journals);
      return pictures.exportBundle(choice.filePaths[0], journals, protectedFiles);
    }
    throw Error('Unknown picture-request action.');
  }
  if (action === 'catalogue.groups') return require('./catalogue-research.cjs').groups();
  if (action === 'catalogue.kits') {
    const currency = require('./catalogue-pricing.cjs').currency(p.currency);
    const ids = p.groups;
    const groups = require('./catalogue-research.cjs').groups();
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > groups.length ||
      new Set<unknown>(ids).size !== ids.length ||
      ids.some((id: unknown) => !groups.some((g: { id: string }) => g.id === id))
    )
      throw Error('Choose supported research groups.');
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose a folder for the research templates',
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled) return null;
    const directory = await fs.promises.mkdtemp(path.join(r.filePaths[0], 'SlotForge-catalogue-kits-'));
    for (const id of ids)
      exportJSON(path.join(directory, id + '.json'), catalogueImport.kit(id, currency), protectedFiles);
    return { directory, count: ids.length };
  }
  if (action === 'catalogue.kit') {
    const currency = require('./catalogue-pricing.cjs').currency(p.currency);
    const r = await dialog.showSaveDialog(win, {
      title: 'Save manufacturer catalogue import kit',
      defaultPath: 'SlotForge-catalogue-kit.json',
      filters: [{ name: 'Catalogue JSON kit', extensions: ['json'] }]
    });
    return r.canceled ? null : exportJSON(r.filePath, catalogueImport.kit(undefined, currency), protectedFiles);
  }
  if (action === 'catalogue.instructions') return catalogueImport.instructions;
  if (action === 'catalogue.pick') {
    const identity = store.data.id;
    const r = await dialog.showOpenDialog(win, {
      title: 'Review manufacturer catalogues',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'SlotForge catalogue JSON', extensions: ['json'] }]
    });
    if (r.canceled) return null;
    const batch: import('./catalogue-batch.cjs').CatalogueBatchApi = require('./catalogue-batch.cjs'),
      files = await batch.readFiles(r.filePaths);
    if (club.store !== store || store.data.id !== identity)
      throw Error('The collection changed. Import the catalogues again.');
    if (files.length === 1 && files[0].input?.format === 'slotforge-catalogue-images') {
      if (!picturePreviews) throw Error('Picture previews are unavailable: ' + picturePreviewError);
      return {
        picturePreview: await picturePreviews.batches!.importFiles([
          { name: files[0].name, bytes: Buffer.from(JSON.stringify(files[0].input)) }
        ])
      };
    }
    const result = batch.combine(files);
    return { ...result, preview: store.plan('catalogue.preview', { input: result.input }) };
  }
  if (action === 'guide.pick') {
    const r = await dialog.showOpenDialog(win, {
      title: 'Add a manual or part guide',
      properties: ['openFile'],
      filters: [{ name: 'PDF or image', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (r.canceled) return null;
    const document = readDocument(r.filePaths[0]);
    if (!require('./guides.cjs').allowed.has(document.mime)) throw Error('Choose a PDF or supported image.');
    let picture = '';
    if (document.mime.startsWith('image/')) {
      const image = nativeImage.createFromBuffer(Buffer.from(document.data, 'base64'));
      if (image.isEmpty()) throw Error('This image could not be opened.');
      const { width, height } = image.getSize(),
        small = image.resize(width >= height ? { width: Math.min(480, width) } : { height: Math.min(480, height) });
      picture = 'data:image/jpeg;base64,' + small.toJPEG(75).toString('base64');
    }
    return { document, picture };
  }
  if (action === 'document.pick') {
    const r = await dialog.showOpenDialog(win, {
      title: 'Attach a private document',
      properties: ['openFile'],
      filters: [{ name: 'Supported documents', extensions: Object.keys(TYPES).map(e => e.slice(1)) }]
    });
    return r.canceled ? null : readDocument(r.filePaths[0]);
  }
  if (action === 'document.open' || action === 'document.export') {
    const doc = store.data.documents.find((d: CollectionDocument) => d.id === p.id);
    if (!doc) throw Error('Document not found.');
    const bytes = validateDocument(doc)!; // with its data (not metadata only)
    if (action === 'document.export') {
      const r = await dialog.showSaveDialog(win, { title: 'Save document copy', defaultPath: doc.name });
      return r.canceled ? null : exportBytes(r.filePath, bytes, protectedFiles);
    }
    const directory = fs.mkdtempSync(path.join(app.getPath('temp'), 'slotforge-document-')),
      file = path.join(directory, 'attachment-' + doc.id + path.extname(doc.name).toLowerCase());
    temporaryDocuments.push({ directory, file });
    fs.writeFileSync(file, bytes, { flag: 'wx' });
    const error = await shell.openPath(file);
    if (error) throw Error(error);
    return { opened: true };
  }
  if (action === 'assembly-image') {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose an assembly photograph',
      properties: ['openFile'],
      filters: [{ name: 'Still photographs', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (r.canceled) return null;
    const file = await fs.promises.open(r.filePaths[0], 'r');
    let bytes;
    try {
      const max = require('./catalogue-pictures-contract.cjs').limits.sourcePhotoBytes;
      bytes = Buffer.alloc(max + 1);
      let size = 0;
      while (size < bytes.length) {
        const read = await file.read(bytes, size, bytes.length - size, null);
        if (!read.bytesRead) break;
        size += read.bytesRead;
      }
      if (size > max) throw Error('This original is too large. Choose a photograph smaller than 9 MiB.');
      bytes = bytes.subarray(0, size);
    } finally {
      await file.close();
    }
    const data = require('./photo-import.cjs').originalPhoto(bytes);
    await assemblyPhotoDecoder.decode(data);
    return { name: path.basename(r.filePaths[0]), data };
  }
  if (action === 'image') {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose a car photo',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    });
    if (r.canceled) return null;
    const file = r.filePaths[0];
    if (fs.statSync(file).size > 25 * 1024 * 1024) throw new Error('Choose an image smaller than 25 MB.');
    return importPhoto(path.basename(file), fs.readFileSync(file));
  }
  if (action === 'image-drop') {
    // A photo dragged in from Explorer: the window reads the dropped file, this checks it exactly
    // like a picked one. No path crosses over, so the window cannot ask for any other file.
    const name = typeof p.name === 'string' ? path.basename(p.name).slice(0, 255) : '';
    if (!/\.(?:png|jpe?g|webp)$/i.test(name)) throw new Error('Drop a PNG, JPEG or WebP photo.');
    // Base64 text: IPC payloads pass through media.expand(), which keeps strings as they are.
    if (typeof p.base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(p.base64))
      throw new Error('This image could not be opened.');
    if (p.base64.length > Math.ceil((25 * 1024 * 1024) / 3) * 4) throw new Error('Choose an image smaller than 25 MB.');
    return importPhoto(name, Buffer.from(p.base64, 'base64'));
  }
  async function importPhoto(name: string, bytes: Buffer) {
    const input = nativeImage.createFromBuffer(bytes);
    if (input.isEmpty()) throw new Error('This image could not be opened.');
    try {
      return { name, data: require('./photo-import.cjs').originalPhoto(bytes) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'PHOTO_TOO_LARGE') throw error;
      const choice = await dialog.showMessageBox(win, {
        type: 'question',
        title: 'Keep the original or use a smaller copy?',
        message: (error as Error).message,
        detail:
          'Choose another file to preserve its original bytes, or explicitly import a JPEG copy up to 1,600 pixels. Your source file will not be changed.',
        buttons: ['Cancel', 'Import smaller copy'],
        defaultId: 0,
        cancelId: 0
      });
      if (choice.response !== 1) return null;
      const { width, height } = input.getSize(),
        scaled =
          Math.max(width, height) > 1600 ? input.resize(width >= height ? { width: 1600 } : { height: 1600 }) : input;
      return { name, data: require('./photo-import.cjs').originalPhoto(scaled.toJPEG(88)) };
    }
  }
  if (action === 'backup' || action === 'backup-previous') {
    const previous = action === 'backup-previous',
      r = await dialog.showSaveDialog(win, {
        title: previous ? 'Save previous revision' : 'Save complete backup',
        defaultPath: previous ? 'SlotForge-previous-revision.sfpbackup' : 'SlotForge-backup.sfpbackup',
        filters: [
          { name: 'SlotForge portable backup', extensions: ['sfpbackup'] },
          { name: 'Legacy JSON backup', extensions: ['json'] }
        ]
      });
    if (r.canceled) return null;
    if (path.extname(r.filePath).toLowerCase() === '.json') {
      const db = previous ? store.previousSnapshot() : store.snapshot();
      if (!db) throw Error('There is no preceding saved revision yet.');
      return exportJSON(
        r.filePath,
        { format: 'slotforge-backup', version: 1, created: new Date().toISOString(), database: db },
        protectedFiles
      );
    }
    try {
      return await store.exclusiveFileOperation(() => {
        if (!store.expectedIdentity) store.persist(store.data);
        return backupJobs.run('export', store.file!, r.filePath, {
          previous,
          expectedIdentity: store.expectedIdentity,
          protectedFiles
        });
      });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'CANCELLED') return null;
      throw e;
    }
  }
  if (action === 'export' || action === 'export-timing') {
    const db = store.snapshot();
    const content =
      action === 'export-timing'
        ? timingExport(db, p.ids || [], p.options || {})
        : require('./car-file.cjs').write(db, p.ids || [], p.options || {});
    const r = await dialog.showSaveDialog(win, {
      title: action === 'export-timing' ? 'Export cars for SlotForge Timing' : 'Export selected cars',
      defaultPath: action === 'export-timing' ? 'slotforge-timing-export.json' : 'SlotForge-cars.json',
      filters: [{ name: 'SlotForge JSON', extensions: ['json'] }]
    });
    if (r.canceled) return null;
    return exportJSON(r.filePath, content, protectedFiles);
  }
  if (action === 'import') {
    const r = await dialog.showOpenDialog(win, {
      title: 'Import cars for review',
      properties: ['openFile'],
      filters: [{ name: 'SlotForge Paddock or Timing export', extensions: ['json'] }]
    });
    if (r.canceled) return null;
    const input = readJSON(r.filePaths[0]),
      timing = input?.format === 'slotforge-timing-export',
      submission = timing ? { package: timingPackage(input) } : require('./car-file.cjs').read(input);
    return {
      ...(await club.mutate('submission.add', submission)),
      importKind: timing ? 'timing' : 'package',
      carCount: submission.package.cars.length
    };
  }
  if (action === 'restore') {
    const r = await dialog.showOpenDialog(win, {
      title: 'Choose a complete backup',
      properties: ['openFile'],
      filters: [{ name: 'SlotForge backup', extensions: ['sfpbackup', 'json'] }]
    });
    if (r.canceled) return null;
    const revision = store.data.revision;
    const stageFolder = path.join(path.dirname(store.file!), 'backup-staging');
    fs.mkdirSync(stageFolder, { recursive: true });
    const staging = path.join(stageFolder, 'stage-' + require('node:crypto').randomUUID() + '.sqlite');
    const unchanged = () => {
      if (club.store !== store || store.data.club || store.data.revision !== revision)
        throw Error('The collection changed while restoring. Reopen the restore dialog.');
      if (network.sending) throw Error('Wait for the current submission to finish before restoring.');
    };
    try {
      let validated;
      if (path.extname(r.filePaths[0]).toLowerCase() === '.json') {
        const parsed = readJSON(r.filePaths[0]);
        if (parsed.format !== 'slotforge-backup' || parsed.version !== 1)
          throw Error('Choose a complete SlotForge backup.');
        validated = migrate(parsed.database);
      } else {
        await backupJobs.run('stage', r.filePaths[0], staging);
        validated = new Store(staging).data;
      }
      unchanged();
      store.assertIdle();
      const confirm = await dialog.showMessageBox(win, {
        type: 'warning',
        title: 'Replace this database?',
        message: 'Restore ' + validated.settings.name + ' (' + validated.cars.length + ' cars)?',
        detail:
          'This replaces cars, stock, setups, jobs, history and settings. A verified portable recovery backup will be kept in recovery-backups beside the database before replacement.',
        buttons: ['Cancel', 'Replace database'],
        defaultId: 0,
        cancelId: 0
      });
      if (confirm.response !== 1) return null;
      unchanged();
      const recoveryFolder = path.join(path.dirname(store.file!), 'recovery-backups');
      fs.mkdirSync(recoveryFolder, { recursive: true });
      const recovery = path.join(
        recoveryFolder,
        'before-restore-' + Date.now() + '-' + require('node:crypto').randomUUID() + '.sfpbackup'
      );
      require('./portable-backup.cjs').space(
        path.dirname(store.file!),
        (fs.existsSync(staging) ? fs.statSync(staging).size : 256 * 1024 * 1024) * 3 +
          (fs.existsSync(store.file!) ? fs.statSync(store.file!).size : 0) * 2 +
          64 * 1024 * 1024
      );
      await store.exclusiveFileOperation(() => {
        unchanged();
        if (!store.expectedIdentity) store.persist(store.data);
        return backupJobs.run('export', store.file!, recovery, {
          expectedIdentity: store.expectedIdentity,
          protectedFiles
        });
      });
      unchanged();
      await network.stop();
      unchanged();
      backupJobs.notify({
        id: 'commit',
        phase: 'Committing restored collection',
        done: 0,
        total: 1,
        cancelable: false
      });
      const restored = await store.restoreAsync(validated, revision, unchanged);
      network.disconnect();
      network.discardSubmission();
      return restored;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'CANCELLED') return null;
      throw e;
    } finally {
      backupJobs.notify(null);
      for (const file of [staging, staging + '-journal'])
        if (fs.existsSync(file))
          try {
            fs.unlinkSync(file);
          } catch {
            /* Reserved staging files are reclaimed at the next start. */
          }
    }
  }
  throw new Error('Unknown file operation.');
}
const startupTask = app
  .whenReady()
  .then(async () => {
    if (!ownsInstance) return;
    startupFeedback = require('./startup-feedback.cjs').create({
      BrowserWindow,
      visible: !smoke && !libraryStartup,
      quit: () => {
        startupClosing = true;
        app.quit();
      }
    });
    if (startupClosing || waitingToQuit) return;
    const backupStaging = path.join(app.getPath('userData'), 'backup-staging');
    if (fs.existsSync(backupStaging))
      for (const name of fs.readdirSync(backupStaging))
        if (/^stage-[a-f0-9-]{36}\.sqlite(?:-journal)?$/.test(name)) {
          const file = path.resolve(backupStaging, name);
          if (path.dirname(file) === path.resolve(backupStaging))
            try {
              if (fs.lstatSync(file).isFile()) fs.unlinkSync(file);
            } catch {}
        }
    media.folder = path.join(app.getPath('userData'), 'media-staging');
    fs.mkdirSync(media.folder, { recursive: true });
    // The single-instance lock owns this reserved staging directory. Reclaim
    // only our UUID-named temporary files; never enumerate or remove user photos.
    for (const name of fs.readdirSync(media.folder))
      if (/^[a-f0-9-]{36}\.media$/.test(name)) {
        const file = path.resolve(media.folder, name);
        if (path.dirname(file) === path.resolve(media.folder))
          try {
            if (fs.statSync(file).isFile()) fs.unlinkSync(file);
          } catch {}
      }
    protocol.handle('paddock-media', async request => {
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      try {
        if (request.url.startsWith('paddock-media://catalogue-preview/')) {
          const image = await picturePreviews?.response(request.url);
          return image
            ? new Response(image.bytes, { headers: { 'Content-Type': image.mime, 'Cache-Control': 'no-store' } })
            : new Response(null, { status: 404 });
        }
        const found = media.lookup(request.url);
        if (!found) return new Response(null, { status: 404 });
        let image;
        if (found.thumbnail) {
          image = await sharedPreviews.get(found.entry);
          if (image === undefined)
            image = await thumbnails.get(found.entry.meta.hash, request.url.replace('?thumbnail=1', ''));
        } else image = await media.responseAsync(request.url);
        if (!image) return new Response(null, { status: 503 });
        return new Response(image.bytes as Uint8Array<ArrayBuffer>, {
          // Only photographs are issued (a photograph's type is always known).
          headers: { 'Content-Type': image.mime!, 'Cache-Control': 'private, max-age=3600' }
        });
      } catch {
        return new Response(null, { status: 500 });
      }
    });
    try {
      let collectionFile = path.join(app.getPath('userData'), 'database.json');
      if ((!smoke && require('./shared-library-activation.json').enabled) || sharedSmoke) {
        const isolated = process.argv.includes('--test-collection');
        sharedRoot = sharedSmoke
          ? path.join(sharedSmoke, 'shared')
          : isolated
            ? path.join(app.getPath('userData'), 'shared-library')
            : require('./shared-library-location.cjs').directory();
        // A move requested in Settings runs here, before anything opens the library.
        if (!sharedSmoke)
          libraryMoveResult = await require('./shared-library-move.cjs').runPending({
            profile: app.getPath('userData'),
            root: sharedRoot,
            dialog
          });
        const library = await require('../packages/shared-library/index.cjs').open({
          application: 'SlotForge Paddock',
          installationId: 'paddock-desktop',
          legacyPaddockPath: collectionFile,
          sharedRoot,
          ...(isolated ? { legacyProfiles: [] } : {}),
          appData: sharedSmoke ? path.join(sharedSmoke, 'profiles') : app.getPath('appData')
        });
        try {
          collectionFile = (await library.status()).file;
        } finally {
          await library.close();
        }
      }
      store = await Store.open(collectionFile);
      // The very first editor also needs a durable generation for retry identity.
      if (store.expectedIdentity === null) await store.exclusiveFileOperation(() => store.persistAsync(store.data));
    } catch (e) {
      if (!startupClosing)
        dialog.showErrorBox(
          'SlotForge database could not be opened',
          (e as Error).message + '\nYour existing files have not been replaced.'
        );
      app.quit();
      return;
    }
    if (startupClosing || waitingToQuit) {
      app.quit();
      return;
    }
    if (app.isPackaged)
      app.setAsDefaultProtocolClient(
        'slotforge-paddock',
        process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || process.execPath
      );
    network = new Network(
      store,
      change => {
        if (win && !win.isDestroyed()) win.webContents.send('sf:changed', change);
      },
      result => {
        if (win && !win.isDestroyed()) win.webContents.send('sf:network-state', media.project(result));
      }
    );
    try {
      club = new Club(store, network, app.getPath('userData'), change => {
        if (win && !win.isDestroyed()) win.webContents.send('sf:changed', change);
      });
    } catch (e) {
      dialog.showErrorBox(
        'Club copy could not be opened',
        (e as Error).message + '\nYour personal database and club files have not been replaced.'
      );
      app.quit();
      return;
    }
    club.backupJobs = backupJobs;
    // The standard folder sits in Paddock's profile: never synced to OneDrive/iCloud without the user choosing so.
    autoBackup = new (require('./auto-backup.cjs').AutoBackup)({
      profile: app.getPath('userData'),
      defaultFolder: path.join(app.getPath('userData'), 'Automatic backups'),
      getStore: () => store,
      jobs: backupJobs,
      // Also busy while any request is in progress: it may be waiting on a file dialog that took focus.
      busy: () => restoring || startupClosing || userRequests > 0 || !!network?.retirement?.busy,
      idleFor: () =>
        !win || win.isDestroyed() || !win.isVisible() || !win.isFocused()
          ? Infinity
          : powerMonitor.getSystemIdleTime() * 1000,
      protectedFiles: () => store.protectedFiles(),
      onChange: () => {
        if (win && !win.isDestroyed()) win.webContents.send('sf:auto-backup');
      }
    });
    network.retirement = new (require('./sharing-retirement.cjs').SharingRetirement)(
      network,
      club,
      app.getPath('userData')
    );
    let lastPreviewWrite: unknown;
    store.subscribe(() => {
      const change = store.photoPreviewWrites;
      if (change && change !== lastPreviewWrite && change.revision === store.data.revision) {
        lastPreviewWrite = change;
        sharedPreviews.warm(change.ids);
      }
    });
    try {
      resultInbox = new (require('./result-inbox.cjs').ResultInbox)(app.getPath('userData'));
    } catch {
      resultInbox = {
        file: path.join(app.getPath('userData'), 'result-review.sqlite'),
        read: () => ({
          total: 0,
          error:
            'Race-result notices could not be opened. Saved results remain available in each car’s Performance section. Check the profile storage and restart Paddock.'
        }),
        seen: () => {
          throw Error('Race-result notices are unavailable.');
        },
        close: () => {}
      };
    }
    store.resultInbox = resultInbox;
    const localModule: import('./local-library.cjs').LocalLibraryApi = require('./local-library.cjs');
    localLibrary = new localModule.LocalLibrary({
      store,
      profile: app.getPath('userData'),
      launcher: launchCommand,
      folder:
        smoke || process.argv.includes('--test-collection')
          ? path.join(app.getPath('userData'), 'local-library-v1')
          : localModule.directory(),
      available: () => !restoring && (!store.data.club || club.coordinator),
      unavailableReason: () =>
        restoring
          ? 'A database replacement is in progress.'
          : 'This copy belongs to another dealership. Connect Timing to its original host.',
      onStatus: () => {
        backgroundMode?.refresh();
        network.notify();
      },
      onChange: (change: unknown) => {
        if (win && !win.isDestroyed()) win.webContents.send('sf:changed', change);
      }
    });
    network.localLibrary = localLibrary;
    network.sharedFileStatus = () => require('./library-status.cjs').libraryStatus(store, sharedRoot);
    portal = new (require('./paddock-portal.cjs').PaddockPortal)({
      getStore: () => club.store,
      available: (candidate = store) =>
        !restoring && !startupClosing && club.store === store && !candidate.data.club?.replica,
      validatePhoto: (bytes: Buffer) => {
        require('./portal-photo.cjs').check(bytes);
        if (nativeImage.createFromBuffer(bytes).isEmpty())
          throw Object.assign(Error('This photograph could not be opened. Choose another JPEG, PNG or WebP photo.'), {
            code: 'INVALID_PHOTO',
            httpStatus: 400
          });
      },
      makeThumbnail: (picture: string | null | undefined) => {
        try {
          if (!picture) return null;
          const bytes = Buffer.from(picture.split(',')[1], 'base64');
          require('./portal-photo.cjs').check(bytes);
          const image = nativeImage.createFromBuffer(bytes);
          if (image.isEmpty()) return null;
          const size = image.getSize(),
            factor = Math.min(1, 160 / Math.max(size.width, size.height));
          return (
            'data:image/jpeg;base64,' +
            image
              .resize({
                width: Math.max(1, Math.round(size.width * factor)),
                height: Math.max(1, Math.round(size.height * factor))
              })
              .toJPEG(75)
              .toString('base64')
          );
        } catch {
          return null;
        }
      },
      onStatus: () => network.notify(),
      onChange: (change: unknown) => {
        if (win && !win.isDestroyed()) win.webContents.send('sf:changed', change);
      }
    });
    network.portal = portal;
    if (sharedRoot)
      sharedObserver = require('./shared-library-observer.cjs').observe(
        store,
        () => {
          network.notify();
          if (win && !win.isDestroyed()) win.webContents.send('sf:changed', { kind: 'shared-library' });
        },
        (error: Error) => {
          if (win && !win.isDestroyed())
            win.webContents.send('sf:changed', { kind: 'shared-library-error', message: error.message });
        }
      );
    backgroundMode = new (require('./background-mode.cjs').BackgroundMode)({
      profile: app.getPath('userData'),
      app,
      Tray,
      Menu,
      icon: nativeImage
        .createFromPath(path.join(__dirname, '..', 'assets', 'icon.png'))
        .resize({ width: 20, height: 20 }),
      getWindow: () => win,
      getLibrary: () => localLibrary.status(),
      onChange: () => network.notify()
    });
    network.backgroundMode = backgroundMode;
    powerMonitor.on('suspend', () => {
      void portal.stop('The computer went to sleep. Enable the Portal again when ready.');
      localLibrary.suspend();
    });
    powerMonitor.on('resume', () => {
      void localLibrary.recover().catch(() => network.notify());
    });
    // Electron's typings omit the event this listener receives.
    powerMonitor.on('shutdown', (event?: import('electron').Event) => {
      event!.preventDefault();
      backgroundMode.quit();
    });
    // Securing discovery must not delay the first screen. Shutdown still drains
    // LocalLibrary.starting before releasing the profile.
    void localLibrary
      .start()
      .then(() => network.notify())
      .catch(() => network.notify());
    if (!smoke) {
      networkTimer = setInterval(() => network.poll().catch(() => {}), 5000);
      networkTimer.unref();
    }
    // Checks once a minute whether an automatic backup is due; it starts only while Paddock is not in use.
    if (!smoke) {
      autoBackupTimer = setInterval(() => {
        void autoBackup.tick().catch(() => {});
      }, 60 * 1000);
      autoBackupTimer.unref();
    }
    // "A new version is available": installed/portable apps check GitHub by themselves (at most every 12 hours);
    // development copies only check when asked in Settings.
    updateCheck = new (require('./update-check.cjs').UpdateCheck)({
      profile: app.getPath('userData'),
      current: app.getVersion(),
      homepage: require('../package.json').homepage,
      fetch: (url: string, init?: RequestInit) => net.fetch(url, init),
      automatic: app.isPackaged && !smoke,
      onChange: () => {
        if (win && !win.isDestroyed()) win.webContents.send('sf:update-check');
      }
    });
    if (!smoke) {
      updateTimer = setTimeout(() => {
        void updateCheck.tick();
        updateTimer = setInterval(
          () => {
            void updateCheck.tick();
          },
          60 * 60 * 1000
        );
        updateTimer.unref();
      }, 20 * 1000);
      updateTimer.unref();
    }
    assemblyPhotoDecoder = new (require('./assembly-photo-decoder.cjs').AssemblyPhotoDecoder)({
      getWindow: () => win,
      url: entryURL
    });
    spreadsheetImports = new (require('./spreadsheet-import.cjs').SpreadsheetImports)({
      profile: app.getPath('userData'),
      getStore: () => club.store,
      club
    });
    try {
      picturePreviews = new (require('./catalogue-picture-previews.cjs').PicturePreviews)({
        profile: app.getPath('userData'),
        getStore: () => club.store,
        decode: (
          picture: Parameters<typeof assemblyPhotoDecoder.decode>[0],
          options: Parameters<typeof assemblyPhotoDecoder.decode>[1]
        ) => assemblyPhotoDecoder.decode(picture, options)
      });
      new (require('./catalogue-picture-application.cjs').PictureApplication)(picturePreviews, club);
      new (require('./catalogue-picture-batches.cjs').PictureBatches)(picturePreviews);
      club.decodeCataloguePicture = picture => picturePreviews.serialDecode(picture as string, new AbortController().signal);
    } catch (error) {
      picturePreviewError = (error as Error).message;
    }
    win = new BrowserWindow({
      width: 1440,
      height: 980,
      minWidth: 960,
      minHeight: 700,
      show: false,
      backgroundColor: '#171b21',
      icon: path.join(__dirname, '..', 'assets', 'icon.png'),
      title: 'SlotForge Paddock',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(shipped, 'src', 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    backgroundMode.attach(win);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', event => event.preventDefault());
    win.webContents.on('did-start-loading', () => {
      rendererReady = false;
      void picturePreviews?.stop();
      assemblyPhotoDecoder.reset();
      sharedEncoder.reset();
      transfer.clear();
      media.clear();
      thumbnails.clear();
    });
    win.webContents.on('render-process-gone', () => {
      void picturePreviews?.stop();
      assemblyPhotoDecoder.reset();
      sharedEncoder.reset();
    });
    win.webContents.session.setPermissionRequestHandler((wc, permission, callback) =>
      callback(permission === 'fullscreen' && wc === win.webContents && wc.getURL() === entryURL)
    );
    ipcMain.on('sf:media-lease', (event, active: unknown) => {
      if (trustedFrame(event) && typeof active === 'boolean') {
        media.leaseOpen(active);
        mediaSweep();
      }
    });
    ipcMain.on('sf:assembly-photo-result', (event, id: any, result: unknown) => assemblyPhotoDecoder.receive(event, id, result)); // any: untrusted IPC payload
    ipcMain.on('sf:thumbnail-result', (event, id: unknown, result: unknown) => {
      if (trustedFrame(event) && typeof id === 'string') thumbnails.receive(id, result);
    });
    ipcMain.on('sf:shared-thumbnail-ready', event => sharedEncoder.markReady(event));
    ipcMain.on('sf:shared-thumbnail-result', (event, id: any, result: unknown) => sharedEncoder.receive(event, id, result)); // any: untrusted IPC payload
    ipcMain.on('sf:shared-thumbnail-failed', event => {
      if (sharedEncoder.owns(event)) sharedEncoder.reset();
    });
    const mediaTimer = setInterval(() => {
      try {
        mediaSweep();
      } catch {}
    }, 30000);
    mediaTimer.unref();
    win.on('closed', () => {
      clearInterval(mediaTimer);
      void picturePreviews?.stop();
      assemblyPhotoDecoder.reset();
      sharedEncoder.reset();
      thumbnails.clear();
      media.clear();
    });
    ipcMain.handle(
      'sf:read',
      reply((known: any) => // any: untrusted IPC payload
        club.store.withIdle(() => {
          rendererReady = true;
          const openCar = pendingCarLink;
          pendingCarLink = null;
          const current = club.store,
            unchanged =
              known?.databaseId === current.data.id &&
              known?.revision === current.data.revision &&
              known?.dataPath === current.file;
          const result = {
            openCar,
            data: unchanged
              ? null
              : known?.queryView
                ? require('./view-query.cjs').view(current, known.queryView)
                : current.snapshot(),
            club: club.status(),
            network: network.status(),
            remote: known?.databaseId ? undefined : network.cached,
            collection: current.metadata(),
            version: app.getVersion(),
            features: { wishlist: require('./wishlist-activation.json').enabled === true },
            dataPath: current.file
          };
          return known?.queryView ? result : transfer.encode(result, known, current.file!);
        })
      )
    );
    ipcMain.handle(
      'sf:mutate',
      reply(async (action: any, payload: any, known: any) => { // any: untrusted IPC payload; any: untrusted IPC payload; any: untrusted IPC payload
        if (restoring) throw Error('Wait for the database replacement to finish.');
        const current = club.store;
        if (
          (known?.databaseId && known.databaseId !== current.data.id) ||
          (known?.dataPath && known.dataPath !== current.file)
        )
          throw Error('The selected collection changed. Reopen the editor.');
        const result = await club.mutate(action, payload, {
          snapshot: !known?.queryView,
          commandId: known?.commandId,
          databaseId: known?.databaseId,
          epoch: known?.epoch
        });
        try {
          if (known?.queryView) {
            try {
              return { ...result, data: require('./view-query.cjs').view(current, known.queryView) };
            } catch {
              return { ...result, data: require('./view-query.cjs').view(current, { page: 'Overview' }) };
            }
          }
          return transfer.encode(result, known, current.file!);
        } catch (error) {
          if ((result as { commandId?: string }).commandId) (error as NodeJS.ErrnoException).code = 'WRITE_UNCERTAIN';
          throw error;
        }
      })
    );
    ipcMain.handle(
      'sf:portal',
      reply(async (action: unknown, p: Record<string, any> = {}) => { // any: untrusted IPC payload
        if (action === 'stop') {
          await portal.stop();
          return network.status();
        }
        if (action === 'start') {
          if (p.databaseId !== club.store.data.id) throw Error('The collection changed. Reopen Connections.');
          await portal.start();
          return network.status();
        }
        throw Error('Unknown Portal action.');
      })
    );
    ipcMain.handle(
      'sf:plan',
      reply((action: any, payload: any) => club.store.plan(action, payload)) // any: untrusted IPC payload; any: untrusted IPC payload
    );
    // Personal shortcuts do not read, refresh or mutate any collection.
    ipcMain.handle('sf:car-search', async (event, fields: unknown) => {
      if (!trustedFrame(event)) return { error: 'Unauthorised application frame.' };
      try {
        await shell.openExternal(require('./car-search.cjs').googleUrl(fields));
        return { ok: true, value: { opened: true } };
      } catch (e) {
        return { error: (e as Error).message };
      }
    });
    ipcMain.handle('sf:quick-links', async (event, action: unknown, payload: any) => { // any: untrusted IPC payload
      if (!trustedFrame(event)) return { error: 'Unauthorised application frame.' };
      try {
        return await ipcWork.run(async () => {
          if (action === 'read') return { ok: true, value: quickLinks.read() };
          if (action === 'save') return { ok: true, value: quickLinks.save(payload) };
          if (action === 'open') return { ok: true, value: await quickLinks.open(payload?.id) };
          throw Error('Unknown Quick Links operation.');
        });
      } catch (e) {
        return { error: (e as Error).message };
      }
    });
    ipcMain.handle(
      'sf:history-view',
      reply(async (payload: any) => { // any: untrusted IPC payload
        const current = club.store;
        const guard = () => {
          if (restoring || club.store !== current || payload?.databaseId !== current.data.id)
            throw Error('The collection changed. Reopen its history.');
        };
        guard();
        return require('./domain-tasks.cjs').run(current, { kind: 'history-view', input: payload }, guard);
      })
    );
    ipcMain.handle(
      'sf:timing-collection-review',
      reply(async (payload: unknown) => {
        const current = club.store;
        const guard = () => {
          if (restoring || club.store !== current || current !== store || current.data.club?.replica)
            throw Error('Review the Timing collection on its original library computer.');
        };
        guard();
        const revision = current.data.revision;
        try {
          return await require('./domain-tasks.cjs').run(
            current,
            { kind: 'timing-collection-review', input: payload },
            guard
          );
        } finally {
          if (club.store === current && current.data.revision !== revision && win && !win.isDestroyed())
            win.webContents.send('sf:changed', { kind: 'local-import' });
        }
      })
    );
    ipcMain.handle(
      'sf:car-merge',
      reply((payload: any) => { // any: untrusted IPC payload
        const current = club.store;
        if (payload?.action === 'status' && (restoring || current !== store)) return { enabled: false };
        const guard = () => {
          if (restoring || club.store !== current || current !== store)
            throw Object.assign(Error('Open the original collection on its authority computer to review car merges.'), {
              code: 'MERGE_AUTHORITY_REQUIRED'
            });
        };
        return require('./car-merge-review-service.cjs').dispatch(payload, current, guard);
      })
    );
    ipcMain.handle(
      'sf:history-import',
      reply(async (payload: unknown) => {
        const current = club.store;
        const guard = () => {
          if (restoring || club.store !== current || current !== store || current.data.club?.replica)
            throw Error('Open the original local library to review historical imports.');
        };
        guard();
        const revision = current.data.revision;
        try {
          return await require('./domain-tasks.cjs').run(
            current,
            { kind: 'history-import', action: 'review', input: payload },
            guard
          );
        } finally {
          // The worker can recover a durable commit even when its acknowledgement
          // fails. Refresh the owner UI as well as clients observing the change feed.
          if (club.store === current && current.data.revision !== revision && win && !win.isDestroyed())
            win.webContents.send('sf:changed', { kind: 'history-import' });
        }
      })
    );
    ipcMain.handle(
      'sf:query',
      reply((operation: unknown, payload: Record<string, any> = {}) => // any: untrusted IPC payload
        club.store.withIdle(() => {
          if (operation === 'result-seen') {
            if (club.store !== store || payload.databaseId !== store.data.id)
              throw Error('Open the original local library to acknowledge these results.');
            resultInbox.seen(store.data.id, payload);
            return { ok: true };
          }
          if (operation === 'session')
            return require('./sqlite-query.cjs').read(club.store, payload.token, (r: unknown) =>
              require('./query-timing.cjs').session(
                r,
                payload.sourceId,
                payload.sessionId,
                payload.carId,
                payload.offset
              )
            ).value;
          throw Error('Unknown page query.');
        })
      )
    );
    // Search everything (Ctrl+K): reads the open collection in memory; never writes.
    ipcMain.handle(
      'sf:search',
      reply((query: unknown) => {
        if (restoring) throw Error('Wait for the restore to finish.');
        return require('./global-search.cjs').searchStore(club.store, query);
      })
    );
    ipcMain.handle('sf:update-check', async (event, action: unknown, payload: any) => { // any: untrusted IPC payload
      if (!trustedFrame(event)) return { error: 'Unauthorised application frame.' };
      try {
        return {
          ok: true,
          value: await (async () => {
            if (action === 'status') return updateCheck.status();
            if (action === 'check') return await updateCheck.check();
            if (action === 'enable') return updateCheck.setEnabled(payload?.enabled);
            if (action === 'skip') return updateCheck.skip(payload?.version);
            if (action === 'open') {
              await shell.openExternal(updateCheck.releaseUrl());
              return { opened: true };
            }
            throw Error('Unknown update action.');
          })()
        };
      } catch (e) {
        return { error: (e as Error).message, code: (e as NodeJS.ErrnoException).code };
      }
    });
    ipcMain.handle('sf:auto-backup', async (event, action: unknown, payload: any) => { // any: untrusted IPC payload
      if (!trustedFrame(event)) return { error: 'Unauthorised application frame.' };
      userRequests++;
      try {
        return {
          ok: true,
          value: await ipcWork.run(async () => {
            if (action === 'status') return autoBackup.status();
            if (action === 'save') return autoBackup.save(payload || {});
            if (action === 'default-folder') return autoBackup.save({ folder: null });
            if (action === 'choose') {
              const r = await dialog.showOpenDialog(win, {
                title: 'Choose a folder for automatic backups',
                defaultPath: autoBackup.folder(),
                properties: ['openDirectory', 'createDirectory', 'promptToCreate']
              });
              if (r.canceled || !r.filePaths[0]) return null;
              return autoBackup.save({ folder: r.filePaths[0] });
            }
            if (action === 'run') {
              if (restoring) throw Error('Wait for the restore to finish.');
              try {
                const result = await autoBackup.run({ manual: true });
                return { ...autoBackup.status(), result };
              } catch (e) {
                if ((e as NodeJS.ErrnoException).code === 'CANCELLED') return autoBackup.status();
                throw e;
              }
            }
            if (action === 'open') {
              const folder = autoBackup.folder();
              if (!fs.existsSync(folder))
                throw Error('This folder does not exist yet. Paddock creates it with the first backup.');
              const error = await shell.openPath(folder);
              if (error) throw Error(error);
              return { opened: true };
            }
            throw Error('Unknown automatic backup action.');
          })
        };
      } catch (e) {
        return { error: (e as Error).message, code: (e as NodeJS.ErrnoException).code };
      } finally {
        userRequests--;
      }
    });
    ipcMain.handle(
      'sf:file-cancel',
      reply((id: unknown) => backupJobs.cancel(id))
    );
    ipcMain.handle(
      'sf:file',
      reply(async (action: any, p: any, known: any) => { // any: untrusted IPC payload; any: untrusted IPC payload; any: untrusted IPC payload
        if (restoring) throw Error('Wait for the restore to finish.');
        network.retirement!.assertIdle();
        if (['restore', 'database.reset'].includes(action))
          require('./submission-recovery.cjs').assertPreserved(network);
        let result;
        if (['restore', 'database.reset'].includes(action)) restoring = true;
        let replacement;
        try {
          if (['restore', 'database.reset'].includes(action)) await spreadsheetImports?.stop();
          if (['restore', 'database.reset'].includes(action))
            await portal.stop('Paddock Portal was turned off for database replacement.');
          if (sharedRoot && ['restore', 'database.reset'].includes(action))
            replacement = await require('./shared-library-location.cjs').beginReplacement(
              sharedRoot,
              store.file,
              store.data.id
            );
          result = await files(action, p);
        } finally {
          try {
            if (replacement) await require('./shared-library-location.cjs').finishReplacement(sharedRoot, replacement);
          } finally {
            if (['restore', 'database.reset'].includes(action)) restoring = false;
          }
        }
        if (!result || !known?.queryView) return result;
        return club.store.withIdle(() => {
          if (action === 'restore') return require('./view-query.cjs').view(club.store, { page: 'Overview' });
          if (result.data?.schema)
            return {
              ...result,
              data: require('./view-query.cjs').view(
                club.store,
                action === 'database.reset' ? { page: 'Overview' } : known.queryView
              )
            };
          return result;
        });
      })
    );
    ipcMain.handle(
      'sf:club',
      reply(async (action: any, p: any = {}) => { // any: untrusted IPC payload; any: untrusted IPC payload
        network.retirement!.assertIdle();
        if (['enable', 'join', 'disable', 'leave'].includes(action))
          require('./submission-recovery.cjs').assertPreserved(network);
        if (['switch', 'join', 'leave', 'update'].includes(action))
          await portal.stop('The collection changed; Paddock Portal was turned off.');
        if (restoring) throw Error('Wait for the restore to finish.');
        const current = club.store;
        return current.withIdle(async () => {
          if (club.store !== current) throw Error('The collection changed. Reopen this action.');
          switch (action) {
            case 'enable':
              if (network.hostingMode === 'legacy' && network.server)
                throw Error('Use Migrate to Dealership Mode to preserve the existing host.');
              await club.enableAsync(p.name, p.password);
              await network.stop();
              await network.start();
              return club.status();
            case 'disable':
              return club.disableAsync(p);
            case 'password':
              return club.setPassword(p.password);
            case 'start':
              if (!club.coordinator) throw Error('Enable Dealership Mode first.');
              return network.start();
            case 'stop':
              if (!club.coordinator) throw Error('This is not the dealership computer.');
              return network.stop();
            case 'join':
              return club.connect(p);
            case 'switch':
              return club.switchAsync(p.active);
            case 'update':
              return club.update(p.revision);
            case 'preview':
              return club.preview(p.id);
            case 'review':
              return club.reviewAsync(p);
            case 'retry':
              return club.sendOutbox();
            case 'discard':
              return club.discardOutbox();
            case 'leave':
              return club.leaveAsync();
            default:
              throw Error('Unknown club operation.');
          }
        });
      })
    );
    ipcMain.handle(
      'sf:network',
      reply(async (action: any, p: Record<string, any> = {}) => { // any: untrusted IPC payload; any: untrusted IPC payload
        if (restoring) throw Error('Wait for the restore to finish.');
        network.retirement!.assertIdle();
        if (action === 'migrate-host') return network.retirement!.host(p);
        if (action === 'migrate-browser') {
          await portal.stop('The collection changed; Paddock Portal was turned off.');
          return network.retirement!.browser(p);
        }
        if (action === 'migration-ack') return network.retirement!.acknowledge(p);
        if (action === 'recovery-export' || action === 'recovery-import') return submissionRecoveryFile(action);
        if (club.active && ['submit', 'retry'].includes(action))
          throw Error('Open your personal collection before sending a public car package. Club edits use Review.');
        switch (action) {
          case 'background-mode':
            backgroundMode.setEnabled(p.enabled);
            return network.status();
          case 'local-retry':
            await localLibrary.recover();
            return network.status();
          case 'local-access':
            await localLibrary.setEnabled(p.enabled);
            return network.status();
          case 'discover':
            return network.discover();
          case 'controls':
            return network.controls(p);
          case 'auto':
            return network.autoRefresh(p.enabled);
          case 'retry':
            return network.retrySubmission();
          case 'discard':
            return network.discardSubmission();
          case 'start':
            return network.start();
          case 'stop':
            return network.stop();
          case 'connect':
            return network.connect(p.address, p.code);
          case 'refresh':
            return network.refresh();
          case 'disconnect':
            return network.disconnect();
          case 'submit':
            return network.submit(p.ids, p.options);
          default:
            throw new Error('Unknown network operation.');
        }
      })
    );
    startupPage = require('./startup-feedback.cjs').waitForPage({ ipcMain, window: win, trusted: trustedFrame });
    try {
      await win.loadFile(entry);
    } catch (e) {
      startupPage.cancel();
      if (!startupClosing) dialog.showErrorBox('SlotForge could not be displayed', (e as Error).message);
      app.quit();
      return;
    }
    const pageStatus = await startupPage.ready;
    if (startupClosing || win.isDestroyed()) return;
    if (pageStatus !== 'ready' && pageStatus !== 'timeout') {
      dialog.showErrorBox(
        'Paddock could not finish opening',
        'The first page could not be prepared. Please try opening Paddock again. Your saved collection has not been replaced.'
      );
      app.quit();
      return;
    }
    if (smoke) {
      try {
        await localLibrary.start();
        if (sharedSmoke)
          await require('../tests/shared-library-smoke.cjs')(win, store, sharedSmoke, {
            sharedPreviews,
            sharedEncoder,
            media,
            network,
            localLibrary
          });
        else
          await require('../tests/smoke.cjs')(win, store, network, media, {
            picturePreviews,
            assemblyPhotoDecoder,
            spreadsheetImports
          });
        localLibrary?.close();
        app.exit(0);
      } catch (e) {
        const ui = await win.webContents.executeJavaScript('document.body.innerText').catch(() => null);
        fs.writeFileSync(
          path.join(__dirname, '..', '.qa', 'smoke-result.json'),
          JSON.stringify({ passed: false, error: (e as Error).stack, ui }, null, 2)
        );
        console.error((e as Error).stack);
        localLibrary?.close();
        app.exit(1);
      }
    } else if (libraryStartup) {
      await localLibrary.start();
      backgroundMode.startHidden();
    } else backgroundMode.open();
    if (libraryMoveResult && !smoke) {
      const r = libraryMoveResult;
      libraryMoveResult = null;
      void dialog
        .showMessageBox(
          win,
          r.status === 'moved'
            ? {
                type: 'info',
                title: 'Library moved',
                message: 'The shared library has moved.',
                detail: `Paddock and SlotForge Timing now use:\n${r.file}\n\nThe old copy was left in place, locked against changes:\n${r.from}\n\nYou can delete it once you have checked Paddock and Timing.`,
                noLink: true
              }
            : r.status === 'cancelled'
              ? {
                  type: 'info',
                  title: 'Library not moved',
                  message: 'The move was cancelled.',
                  detail: 'The library is still in its original folder.',
                  noLink: true
                }
              : {
                  type: 'warning',
                  title: 'Library not moved',
                  message: 'The library could not be moved.',
                  detail: r.error + '\n\nThe library is still in its original folder. Nothing was lost.',
                  noLink: true
                }
        )
        .catch(() => {});
    }
    startupFeedback?.dispose();
    startupFeedback = null;
  })
  .catch((error: Error) => {
    if (!startupClosing) dialog.showErrorBox('Paddock could not finish opening', error.message);
    app.quit();
  });
app.on('activate', () => (startupFeedback ? startupFeedback.focus() : backgroundMode?.open()));
app.on('window-all-closed', () => app.quit());
app.on('second-instance', (_event, argv) => {
  if (argv.some(a => a.startsWith(launcherModule.PREFIX))) return;
  for (const arg of argv) acceptCarLink(arg);
  if (startupFeedback) startupFeedback.focus();
  else if (win && !win.isDestroyed()) backgroundMode?.open();
});
async function submissionRecoveryFile(action: string) {
  const R: import('./submission-recovery.cjs').SubmissionRecoveryApi = require('./submission-recovery.cjs');
  network.retirement!.assertIdle();
  if (network.sending) throw Error('Wait for the submission to finish.');
  if (action === 'recovery-export') {
    if (!network.pending) throw Error('There is no pending submission.');
    const pending = network.pending,
      bytes = R.encode(pending),
      proof = R.fingerprint(pending);
    const r = await dialog.showSaveDialog(win, {
      title: 'Save pending submission recovery',
      defaultPath: 'SlotForge-pending-submission.json',
      filters: [{ name: 'Submission recovery JSON', extensions: ['json'] }]
    });
    if (r.canceled) return null;
    if (network.pending !== pending || R.fingerprint(network.pending) !== proof)
      throw Error('The pending submission changed. Reopen recovery.');
    const protectedFiles = [
      ...store.protectedFiles(),
      club.file,
      network.retirement!.file,
      ...(club.loadedCache ? club.loadedCache.protectedFiles() : [])
    ];
    exportBytes(r.filePath, bytes, protectedFiles);
    network.recoveryProof = proof;
    network.recoveryPending = pending;
    network.notify();
    return { saved: true };
  }
  const r = await dialog.showOpenDialog(win, {
    title: 'Open pending submission recovery',
    properties: ['openFile'],
    filters: [{ name: 'Submission recovery JSON', extensions: ['json'] }]
  });
  if (r.canceled) return null;
  network.retirement!.assertIdle();
  return R.restore(network, readJSON(r.filePaths[0], R.FILE_MAX));
}
let recoveryQuitPrompt = false;
let waitingToQuit = false,
  quitReady = false;
app.on('before-quit', event => {
  if (quitReady) return;
  if (network?.pending && !require('./submission-recovery.cjs').saved(network)) {
    event.preventDefault();
    if (recoveryQuitPrompt) return;
    recoveryQuitPrompt = true;
    void (async () => {
      const r = await dialog.showMessageBox(win, {
        type: 'warning',
        title: 'Pending submission',
        message: 'Save the pending submission before quitting.',
        detail:
          'The host may already have received it. A recovery file keeps the same package for safe retry. You can also keep Paddock open and retry or explicitly discard it in Settings → Database.',
        buttons: ['Keep Paddock open', 'Save recovery and quit'],
        defaultId: 0,
        cancelId: 0
      });
      if (r.response === 1 && (await submissionRecoveryFile('recovery-export'))) {
        recoveryQuitPrompt = false;
        app.quit();
      }
    })()
      .catch(e => dialog.showErrorBox('Recovery was not saved', e.message))
      .finally(() => {
        recoveryQuitPrompt = false;
      });
    return;
  }
  event.preventDefault();
  if (spreadsheetImports?.work) spreadsheetImports.work.stopped = true;
  backgroundMode?.beginQuit();
  startupClosing = true;
  startupPage?.cancel();
  void autoBackup?.stop();
  clearInterval(autoBackupTimer);
  clearTimeout(updateTimer);
  clearInterval(updateTimer);
  updateCheck?.stop();
  ipcWork.stop();
  clearInterval(networkTimer);
  network?.quiesce();
  club?.quiesce();
  localLibrary?.quiesce();
  if (waitingToQuit) return;
  waitingToQuit = true;
  void (async () => {
    // Startup may still be creating the first store. Wait for the whole bootstrap,
    // then recheck producers before draining every accepted IPC/HTTP operation.
    await Promise.allSettled([startupTask]);
    network?.quiesce();
    club?.quiesce();
    localLibrary?.quiesce();
    await autoBackup?.stop();
    await Promise.all([ipcWork.idle(), network?.idle(), club?.idle(), localLibrary?.idle()]);
    await portal?.stop();
    await spreadsheetImports?.close();
    await picturePreviews?.close();
    await sharedObserver?.close();
    await sharedPreviews.close();
    await Promise.all([store?.whenIdle(), club?.loadedCache?.whenIdle(), require('./collection-open.cjs').whenIdle()]);
    startupFeedback?.dispose();
    startupFeedback = null;
    club?.close();
    network?.close();
    localLibrary?.close();
    backgroundMode?.close();
    resultInbox?.close();
    quitReady = true;
    app.quit();
  })().catch(error => {
    waitingToQuit = false;
    dialog.showErrorBox(
      'Paddock could not finish closing',
      error.message + '\nPending work has not been forcibly stopped. Try closing again.'
    );
  });
});
app.on('will-quit', () => {
  for (const { file, directory } of temporaryDocuments) {
    try {
      fs.unlinkSync(file);
      fs.rmdirSync(directory);
    } catch {
      /* An external viewer may still hold its temporary copy open. */
    }
  }
});
