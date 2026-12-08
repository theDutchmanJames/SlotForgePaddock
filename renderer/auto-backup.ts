'use strict';
// Settings → Backups. The settings live on this computer, not in the collection.
/** AutoBackup.status() in src/auto-backup.cts, as the main process answers it. */
interface AutoBackupStatus {
  enabled: boolean;
  every: keyof typeof AUTO_BACKUP_EVERY;
  keep: number;
  folder: string;
  defaultFolder: string;
  customFolder: boolean;
  lastSuccess: { at: number; size: number } | null;
  lastError: { message: string; at?: number; code?: string } | null;
  nextDue: number | null;
  running: boolean;
  keepRange: [number, number];
}
/** Shown instead of the status when it could not be read. */
interface AutoBackupFailure {
  error: string;
}
let autoBackupState: AutoBackupStatus | AutoBackupFailure | null = null;
let autoBackupLoading = false;
const AUTO_BACKUP_EVERY = { day: 'Every day', week: 'Every week', month: 'Every month' };

function autoBackupWhen(ms: number) {
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Says when and why the last automatic backup failed, and for a full drive whether there is room again
 * now. The status keeps the failure until the next backup works, so without the date it reads as current.
 */
function autoBackupMissed(s: AutoBackupStatus) {
  const e = s.lastError!,
    storage = db._view?.storage,
    libDrive = settingsDrive(net.sharedFile?.folder || dataPath),
    sameDrive = !s.customFolder || settingsDrive(s.folder) === libDrive,
    full = e.code === 'NO_SPACE',
    // Main keeps 5% of the drive free, at most 20 GiB, plus the file with a margin: check against the most.
    room =
      full &&
      sameDrive &&
      storage?.freeBytes != null &&
      storage.fileBytes != null &&
      storage.freeBytes > storage.fileBytes * 1.2 + 20 * 1073741824;
  const when = e.at ? `On ${esc(autoBackupWhen(e.at))}` : 'Last time';
  const text = full
    ? `${when} the drive was too full.${room ? ` There is room again now (<span class="mono">${esc(settingsSize(storage!.freeBytes))}</span> free).` : ' Free up space or choose a folder on another drive.'}`
    : `${when} it stopped: ${esc(e.message)}`;
  return { text, room };
}

function autoBackupSize(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / 1024 / 1024 / 1024).toFixed(1) + ' GB';
  if (bytes >= 1024 * 1024) return Math.round(bytes / 1024 / 1024) + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

async function loadAutoBackupStatus() {
  if (autoBackupLoading) return;
  autoBackupLoading = true;
  try {
    autoBackupState = await api('autoBackup', 'status');
  } catch (e) {
    autoBackupState = { error: (e as Error).message };
  } finally {
    autoBackupLoading = false;
  }
  if (page === 'Settings') render();
}

function autoBackupNextText(s: AutoBackupStatus) {
  if (!s.enabled) return 'Off';
  if (s.running) return 'Running now…';
  if (!s.nextDue || s.nextDue <= Date.now()) return 'Soon, the next time Paddock is not in use';
  return autoBackupWhen(s.nextDue);
}

/** Settings → Backups, without a panel round it (settings-page.ts gives each section its own heading). */
function autoBackupSettingsBody() {
  // A failure has only its message, so past the check below the state is the status.
  const s = autoBackupState as (AutoBackupStatus & Partial<AutoBackupFailure>) | null;
  if (!s) {
    void loadAutoBackupStatus();
    return '<p class="muted">Loading…</p>';
  }
  if (s.error) return `<p class="note warning">${esc(s.error)}</p>`;
  const last = s.lastSuccess
    ? `${autoBackupWhen(s.lastSuccess.at)} · ${autoBackupSize(s.lastSuccess.size)}`
    : 'None yet';
  const missed = s.lastError ? autoBackupMissed(s) : null;
  const problem =
    missed && s.enabled ? `<p class="note warning auto-backup-problem"><strong>A backup was missed.</strong> ${missed.text}</p>` : '';
  const intro = s.enabled
    ? `<p class="muted">Paddock makes a complete backup ${esc(AUTO_BACKUP_EVERY[s.every].toLowerCase())} and keeps the newest ${s.keep}. It waits until you are not using Paddock and stops at once when you start working again.</p>`
    : '<p class="muted">Automatic backups are off. Turn them on to keep recent complete backups without having to remember.</p>';
  const body =
    intro +
    problem +
    dl([
      ['Status', s.enabled ? 'On' : 'Off'],
      ['Schedule', `${AUTO_BACKUP_EVERY[s.every]} · keep ${s.keep}`],
      ['Last backup', last],
      ['Next backup', autoBackupNextText(s)]
    ]) +
    `<h3 class="mt">Backup folder</h3><div class="settings-path">${esc(s.folder)}</div>` +
    (s.customFolder
      ? ''
      : '<p class="tiny muted">The standard folder, inside Paddock\'s own profile folder on this computer. Choose a folder on another drive or a USB disk to protect against a broken disk.</p>') +
    `<div class="actions mt">${btn(icon('edit') + ' Change schedule…', 'auto-backup-edit', s.enabled ? '' : 'primary')}` +
    `${btn('Choose folder…', 'auto-backup-folder')}` +
    `${s.customFolder ? btn('Use standard folder', 'auto-backup-default-folder') : ''}` +
    `${btn('Open folder', 'auto-backup-open', 'outline')}` +
    `${btn(icon('database') + ' Back up now', 'auto-backup-run')}</div>` +
    `<h3 class="mt">Your own backup files</h3><p class="tiny muted">Save a complete backup anywhere you like, or replace this collection from one. Paddock asks before replacing anything and keeps the current file as a recovery copy.</p>` +
    `<div class="actions">${btn('Save a backup as…', 'backup')}${btn('Restore a backup…', 'restore-backup', 'danger')}</div>` +
    '<p class="tiny muted mt">Only automatic backups of this collection are removed when there are more than you keep. Your own backups and other files in the folder are never touched. Settings here apply to this computer only.</p>';
  return body;
}

async function autoBackupAction(action: string) {
  if (!action.startsWith('auto-backup-')) return false;
  const refresh = (value: unknown) => {
    if (value && typeof value === 'object' && 'enabled' in value) autoBackupState = value as AutoBackupStatus;
    render();
  };
  if (action === 'auto-backup-edit') {
    const s: Partial<AutoBackupStatus> = (autoBackupState || {}) as Partial<AutoBackupStatus>;
    const everyOptions = Object.entries(AUTO_BACKUP_EVERY)
      .map(([value, text]) => `<option value="${value}" ${value === s.every ? 'selected' : ''}>${esc(text)}</option>`)
      .join('');
    simpleForm(
      'Automatic backups',
      `<label class="check wide"><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''}> Make automatic backups</label>` +
        `<label class="field">How often<select name="every">${everyOptions}</select></label>` +
        `<label class="field">Backups to keep<input name="keep" type="number" min="${s.keepRange?.[0] || 1}" max="${s.keepRange?.[1] || 50}" step="1" value="${esc(s.keep || 5)}" required></label>` +
        '<p class="tiny muted wide">Each backup is a complete copy including photos and documents, so keeping many can take a lot of disk space.</p>',
      async (values) => {
        autoBackupState = await api('autoBackup', 'save', {
          enabled: values.enabled === 'on',
          every: values.every,
          keep: Number(values.keep)
        });
      },
      'Save'
    );
    return true;
  }
  if (action === 'auto-backup-folder') {
    const value = await api('autoBackup', 'choose');
    if (value) {
      refresh(value);
      toast('Automatic backups will be saved in the new folder.');
    }
    return true;
  }
  if (action === 'auto-backup-default-folder') {
    refresh(await api('autoBackup', 'default-folder'));
    toast('Automatic backups will be saved in the standard folder.');
    return true;
  }
  if (action === 'auto-backup-open') {
    await api('autoBackup', 'open');
    return true;
  }
  if (action === 'auto-backup-run') {
    const value = await api('autoBackup', 'run');
    refresh(value);
    if (value?.result) toast(`Backup saved (${autoBackupSize(value.result.size)}).`);
    return true;
  }
  return false;
}

window.slotforge.onAutoBackup(() => {
  void loadAutoBackupStatus();
});
