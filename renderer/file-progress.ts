/** A backup or restore job's progress, as src/backup-jobs.cts reports it (null when it ends). */
interface FileProgressJob {
  id: string;
  phase: string;
  done?: number;
  total?: number;
  cancelable?: boolean;
}
(() => {
  const box = document.querySelector<HTMLElement>('#file-progress'),
    label = document.querySelector<HTMLElement>('#file-progress-label'),
    bar = document.querySelector<HTMLProgressElement>('#file-progress-bar'),
    cancel = document.querySelector<HTMLButtonElement>('#file-progress-cancel');
  let job: FileProgressJob | null | undefined;
  window.slotforge.onFileProgress((value: FileProgressJob | null) => {
    job = value;
    box!.hidden = !value;
    if (!value) return;
    label!.textContent = value.phase;
    bar!.max = Math.max(1, value.total || 1);
    bar!.value = value.done || 0;
    cancel!.hidden = !value.cancelable;
    cancel!.disabled = false;
    cancel!.textContent = 'Cancel';
  });
  cancel!.addEventListener('click', async event => {
    event.stopPropagation();
    if (!job?.cancelable) return;
    cancel!.disabled = true;
    cancel!.textContent = 'Cancelling…';
    await window.slotforge.cancelFile(job.id);
  });
})();
