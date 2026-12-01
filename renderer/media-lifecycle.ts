'use strict';
/** What the image workers post back: the job's ID and its result, passed on to the main process. */
type MediaWorkerReply = MessageEvent<{ id: string; result: unknown }>;
(() => {
  let photoWorker: Worker | null = null,
    photoJob: string | null = null;
  const stopPhoto = () => {
    photoWorker?.terminate();
    photoWorker = null;
    photoJob = null;
  };
  window.slotforge.onAssemblyPhoto((job: { id: string }) => {
    stopPhoto();
    photoJob = job.id;
    photoWorker = new Worker('assembly-photo-worker.js');
    photoWorker.onmessage = ({ data }: MediaWorkerReply) => {
      if (data.id !== photoJob) return;
      window.slotforge.assemblyPhotoResult(data.id, data.result);
      stopPhoto();
    };
    photoWorker.onerror = () => {
      window.slotforge.assemblyPhotoResult(photoJob!, { ok: false });
      stopPhoto();
    };
    photoWorker.postMessage(job);
  });
  window.slotforge.onAssemblyPhotoCancel(id => {
    if (id === photoJob) stopPhoto();
  });
  const worker = new Worker('media-thumbnail-worker.js');
  window.slotforge.onThumbnail((job: unknown) => worker.postMessage(job));
  worker.onmessage = ({ data }: MediaWorkerReply) => window.slotforge.thumbnailResult(data.id, data.result);
  let sharedWorker: Worker | null,
    sharedRestarts = 0;
  function startSharedWorker() {
    sharedWorker?.terminate();
    sharedWorker = new Worker('shared-thumbnail-worker.js');
    const currentWorker = sharedWorker;
    sharedWorker.onmessage = ({ data }: MediaWorkerReply) => window.slotforge.sharedThumbnailResult(data.id, data.result);
    const failed = () => {
      if (sharedWorker !== currentWorker) return;
      window.slotforge.sharedThumbnailFailed();
      sharedWorker.terminate();
      sharedWorker = null;
      if (sharedRestarts++ < 1) startSharedWorker();
    };
    sharedWorker.onerror = failed;
    sharedWorker.onmessageerror = failed;
    window.slotforge.sharedThumbnailReady();
  }
  window.slotforge.onSharedThumbnail((job: unknown) => {
    if (!sharedWorker) startSharedWorker();
    sharedWorker!.postMessage(job);
  });
  startSharedWorker();
  // One lease covers the application dialogs, including nested viewer/editor
  // transitions. Release only when the final dialog closes.
  let active = false;
  const sync = () => {
    const next = !!document.querySelector('dialog[open]');
    if (next !== active) {
      active = next;
      window.slotforge.mediaLease(next);
    }
  };
  new MutationObserver(sync).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open']
  });
})();
