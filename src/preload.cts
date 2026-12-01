import type { AssemblyPhotoJob, CarLink, FileProgress, SlotforgeBridge } from '../types/ipc.js';
type IpcRendererEvent = import('electron').IpcRendererEvent;
const { contextBridge, ipcRenderer, webFrame }: typeof import('electron') = require('electron');
const bridge = {
  startupReady: () => ipcRenderer.send('sf:startup-ready'),
  setZoom: factor => {
    if (![0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].includes(factor)) throw Error('Invalid interface size.');
    webFrame.setZoomFactor(factor);
  },
  mediaLease: active => ipcRenderer.send('sf:media-lease', active),
  thumbnailResult: (id, result) => ipcRenderer.send('sf:thumbnail-result', id, result),
  onThumbnail: callback => ipcRenderer.on('sf:thumbnail', (_event: IpcRendererEvent, job: unknown) => callback(job)),
  onAssemblyPhoto: callback => ipcRenderer.on('sf:assembly-photo-decode', (_event: IpcRendererEvent, job: AssemblyPhotoJob) => callback(job)),
  onAssemblyPhotoCancel: callback => ipcRenderer.on('sf:assembly-photo-cancel', (_event: IpcRendererEvent, id: string) => callback(id)),
  assemblyPhotoResult: (id, result) => ipcRenderer.send('sf:assembly-photo-result', id, result),
  sharedThumbnailReady: () => ipcRenderer.send('sf:shared-thumbnail-ready'),
  sharedThumbnailFailed: () => ipcRenderer.send('sf:shared-thumbnail-failed'),
  sharedThumbnailResult: (id, result) => ipcRenderer.send('sf:shared-thumbnail-result', id, result),
  onSharedThumbnail: callback => ipcRenderer.on('sf:shared-thumbnail', (_event: IpcRendererEvent, job: unknown) => callback(job)),
  read: known => ipcRenderer.invoke('sf:read', known),
  query: (operation, payload) => ipcRenderer.invoke('sf:query', operation, payload),
  carMerge: payload => ipcRenderer.invoke('sf:car-merge', payload),
  historyImport: payload => ipcRenderer.invoke('sf:history-import', payload),
  timingCollectionReview: payload => ipcRenderer.invoke('sf:timing-collection-review', payload),
  historyView: payload => ipcRenderer.invoke('sf:history-view', payload),
  mutate: (action, payload, known) => ipcRenderer.invoke('sf:mutate', action, payload, known),
  club: (action, payload) => ipcRenderer.invoke('sf:club', action, payload),
  plan: (action, payload) => ipcRenderer.invoke('sf:plan', action, payload),
  quickLinks: (action, payload) => ipcRenderer.invoke('sf:quick-links', action, payload),
  autoBackup: (action, payload) => ipcRenderer.invoke('sf:auto-backup', action, payload),
  updateCheck: (action, payload) => ipcRenderer.invoke('sf:update-check', action, payload),
  search: query => ipcRenderer.invoke('sf:search', query),
  onUpdateCheck: callback => {
    const handler = () => callback();
    ipcRenderer.on('sf:update-check', handler);
    return () => ipcRenderer.removeListener('sf:update-check', handler);
  },
  onAutoBackup: callback => {
    const handler = () => callback();
    ipcRenderer.on('sf:auto-backup', handler);
    return () => ipcRenderer.removeListener('sf:auto-backup', handler);
  },
  carSearch: fields => ipcRenderer.invoke('sf:car-search', fields),
  cancelFile: id => ipcRenderer.invoke('sf:file-cancel', id),
  onFileProgress: callback => ipcRenderer.on('sf:file-progress', (_event: IpcRendererEvent, value: FileProgress | null) => callback(value)),
  file: (action, payload, known) => ipcRenderer.invoke('sf:file', action, payload, known),
  portal: (action, payload) => ipcRenderer.invoke('sf:portal', action, payload),
  network: (action, payload) => ipcRenderer.invoke('sf:network', action, payload),
  onOpenCar: callback => {
    const handler = (_event: IpcRendererEvent, value: CarLink) => callback(value);
    ipcRenderer.on('sf:open-car', handler);
    return () => ipcRenderer.removeListener('sf:open-car', handler);
  },
  onNetwork: callback => {
    const handler = (_event: IpcRendererEvent, value: unknown) => callback(value);
    ipcRenderer.on('sf:network-state', handler);
    return () => ipcRenderer.removeListener('sf:network-state', handler);
  },
  onChange: callback => {
    const handler = (_event: IpcRendererEvent, change: import('../types/ipc.js').Change) => callback(change);
    ipcRenderer.on('sf:changed', handler);
    return () => ipcRenderer.removeListener('sf:changed', handler);
  }
} satisfies SlotforgeBridge;
contextBridge.exposeInMainWorld('slotforge', bridge);
