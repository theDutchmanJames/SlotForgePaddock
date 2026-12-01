'use strict';
type Electron = typeof import('electron');
const path: typeof import('node:path') = require('node:path');
function create({
  BrowserWindow,
  quit,
  visible = true
}: {
  BrowserWindow: Electron['BrowserWindow'];
  quit: () => void;
  visible?: boolean;
}) {
  const win = new BrowserWindow({
    width: 500,
    height: 340,
    useContentSize: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    show: false,
    autoHideMenuBar: true,
    title: 'Opening SlotForge Paddock',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#171b21',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  let disposed = false,
    ready = false,
    settle: (painted: boolean) => void;
  const painted = new Promise<boolean>(resolve => {
    settle = resolve;
  });
  // Do not let a missing splash asset block opening the actual collection.
  const timer = setTimeout(() => settle(false), 3000);
  win.once('ready-to-show', () => {
    ready = true;
    if (visible && !disposed && !win.isDestroyed()) win.show();
    clearTimeout(timer);
    settle(true);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.on('close', event => {
    if (!disposed) {
      event.preventDefault();
      win.setTitle('Finishing collection preparation…');
      quit();
    }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'opening.html')).catch(() => {
    clearTimeout(timer);
    settle(false);
  });
  return {
    ready: visible ? painted : Promise.resolve(false),
    focus() {
      if (visible && ready && !disposed && !win.isDestroyed()) {
        win.show();
        win.focus();
      }
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      settle(false);
      if (!win.isDestroyed()) win.destroy();
    }
  };
}
// Loading HTML is not the same as having rendered the first database view.
type PageResult = 'ready' | 'cancelled' | 'failed' | 'timeout';
function waitForPage({
  ipcMain,
  window,
  trusted,
  timeout = 30000
}: {
  ipcMain: Electron['ipcMain'];
  window: import('electron').BrowserWindow;
  trusted: (event: import('electron').IpcMainEvent) => boolean;
  timeout?: number;
}) {
  const contents = window.webContents;
  let done = false,
    resolve: (result: PageResult) => void,
    timer: NodeJS.Timeout;
  const ready = new Promise<PageResult>(r => {
    resolve = r;
  });
  const finish = (result: PageResult) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    ipcMain.removeListener('sf:startup-ready', onReady);
    window.removeListener('closed', onClosed);
    contents.removeListener('render-process-gone', onFailed);
    resolve(result);
  };
  const onReady = (event: import('electron').IpcMainEvent) => {
      if (trusted(event)) finish('ready');
    },
    onClosed = () => finish('cancelled'),
    onFailed = () => finish('failed');
  ipcMain.on('sf:startup-ready', onReady);
  window.once('closed', onClosed);
  contents.once('render-process-gone', onFailed);
  timer = setTimeout(() => finish('timeout'), timeout);
  return { ready, cancel: () => finish('cancelled') };
}
const api = { create, waitForPage };
module.exports = api;
export type StartupFeedbackApi = typeof api;
