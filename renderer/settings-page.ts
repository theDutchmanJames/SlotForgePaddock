'use strict';
// Settings, option A "Safety check first" (docs/ui-reference/settings-2026-12): the page opens by answering
// "is my data safe?" with each fix beside its answer, then a side list grouped by task. Every section is
// the same content and buttons as before, only arranged by what you came to do.

uiIcons.alert = '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5m0 2.6v.1"/>';

/** The side list: groups of [section, icon]. A section name is what `settingsSection` holds. */
const settingsGroups: [string, [string, string][]][] = [
  ['Your data', [['Backups', 'archive'], ['Library file', 'database'], ['Storage', 'box'], ['Updates', 'download']]],
  ['Look and feel', [['Theme', 'palette'], ['Interface size', 'grid'], ['Welcome banner', 'banner']]],
  ['Your collection', [['Custom fields', 'list'], ['Saved views', 'bookmark']]],
  ['Only if you need it', [['Background mode', 'timer'], ['Integration services', 'share'], ['Reset', 'trash']]]
];
/** Older section names (command palette, tests, links in other pages) and where they now live. */
const settingsAliases: Record<string, string> = { Database: 'Backups', Appearance: 'Theme' };
let settingsScrollPending = false;

function settingsSectionName(name: string) {
  const n = settingsAliases[name] || name;
  return settingsGroups.some(([, items]) => items.some(([s]) => s === n)) ? n : 'Backups';
}
function settingsGroupOf(name: string) {
  return settingsGroups.find(([, items]) => items.some(([s]) => s === name))!;
}
function settingsSlug(name: string) {
  return 'settings-sec-' + name.toLowerCase().replace(/[^a-z]+/g, '-');
}
/** Scrolls the chosen section into view once the page has been drawn. */
function settingsScrollSoon() {
  settingsScrollPending = true;
  let tries = 0;
  const go = () => {
    if (!settingsScrollPending) return;
    const el = document.getElementById(settingsSlug(settingsSectionName(settingsSection)));
    if (el && page === 'Settings') {
      settingsScrollPending = false;
      const first = el.parentElement?.firstElementChild === el;
      if (first) document.querySelector('.settings-shell')?.scrollIntoView({ block: 'nearest' });
      else el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else if (++tries < 40) requestAnimationFrame(go);
    else settingsScrollPending = false;
  };
  requestAnimationFrame(go);
}

/** The drive or volume a path is on, so the check can tell whether backups leave the collection's disk. */
function settingsDrive(p: string | null | undefined) {
  if (!p) return '';
  const letter = /^([A-Za-z]):/.exec(p);
  if (letter) return letter[1].toUpperCase() + ':';
  const unc = /^[\\/]{2}([^\\/]+)[\\/]([^\\/]+)/.exec(p);
  if (unc) return ('\\\\' + unc[1] + '\\' + unc[2]).toLowerCase();
  const volume = /^\/(?:Volumes|mnt|media\/[^/]+|run\/media\/[^/]+)\/[^/]+/.exec(p);
  if (volume) return volume[0];
  return p.startsWith('/') ? '/' : '';
}
function settingsSize(n: number | null | undefined) {
  return typeof n === 'number' && Number.isFinite(n)
    ? (n / (n >= 1073741824 ? 1073741824 : 1048576)).toLocaleString(undefined, { maximumFractionDigits: 1 }) +
        (n >= 1073741824 ? ' GiB' : ' MiB')
    : 'Unavailable';
}
function settingsFileName(p: string | null | undefined) {
  return p ? p.split(/[\\/]/).pop() || p : '';
}

type SettingsAnswer = { state: 'ok' | 'warn' | 'busy' | 'info'; title: string; text: string; actions: string };

/** The four answers at the top of the page, from the same status the sections below show. */
function settingsAnswers(): SettingsAnswer[] {
  const lib = net.sharedFile,
    file = lib?.file || dataPath,
    b = autoBackupState as (AutoBackupStatus & Partial<AutoBackupFailure>) | null,
    u = updateState;
  const saved: SettingsAnswer = {
    state: 'ok',
    title: 'Your collection is saved',
    text: `Every change is saved straight away${lib?.shared ? ', in the file Timing shares' : ''}: <b class="mono">${esc(settingsFileName(file) || 'the library file')}</b>.`,
    actions: btn('Library file', 'settings-section', 'small outline', 'Library file')
  };
  let backup: SettingsAnswer;
  if (!b) backup = { state: 'busy', title: 'Checking backups', text: 'Reading the automatic backup status…', actions: '' };
  else if (b.error) backup = { state: 'warn', title: 'Backup status unavailable', text: esc(b.error), actions: '' };
  else if (b.running)
    backup = { state: 'busy', title: 'Backing up now', text: `Making a complete copy into <span class="mono">${esc(b.folder)}</span>.`, actions: '' };
  else if (!b.enabled)
    backup = {
      state: 'warn',
      title: 'Automatic backups are off',
      text: 'Nothing is copied by itself. Turn them on to keep recent complete backups without having to remember.',
      actions: btn('Turn on…', 'auto-backup-edit', 'small primary') + btn('Save a backup as…', 'backup', 'small')
    };
  else if (b.lastError) {
    const missed = autoBackupMissed(b);
    backup = {
      state: 'warn',
      title: 'A backup was missed',
      text: missed.text + (b.lastSuccess ? ` Your newest good backup is from ${esc(autoBackupWhen(b.lastSuccess.at))}.` : ''),
      actions: missed.room
        ? btn('Back up now', 'auto-backup-run', 'small primary') + btn('Choose folder…', 'auto-backup-folder', 'small')
        : btn('Choose folder…', 'auto-backup-folder', 'small primary') + btn('Back up now', 'auto-backup-run', 'small')
    };
  }
  else if (!b.lastSuccess)
    backup = {
      state: 'warn',
      title: 'No backup made yet',
      text: `Automatic backups are on, ${esc(AUTO_BACKUP_EVERY[b.every].toLowerCase())}. Next: ${esc(autoBackupNextText(b))}.`,
      actions: btn('Back up now', 'auto-backup-run', 'small primary')
    };
  else
    backup = {
      state: 'ok',
      title: 'Backups are working',
      text: `Last one ${esc(autoBackupWhen(b.lastSuccess.at))} · ${esc(autoBackupSize(b.lastSuccess.size))}. Next: ${esc(autoBackupNextText(b))}.`,
      actions: btn('Back up now', 'auto-backup-run', 'small outline')
    };
  let away: SettingsAnswer;
  const libDrive = settingsDrive(lib?.folder || file),
    bkDrive = settingsDrive(b && !b.error ? b.folder : '');
  if (!b || b.error) away = { state: 'busy', title: 'Copy on another drive', text: 'Waiting for the backup status…', actions: '' };
  else if (b.enabled && libDrive && bkDrive && libDrive !== bkDrive)
    away = {
      state: 'ok',
      title: 'Backups go to another drive',
      text: `Automatic backups are saved on <b class="mono">${esc(bkDrive)}</b>, away from the collection on <b class="mono">${esc(libDrive)}</b>.`,
      actions: btn('Open folder', 'auto-backup-open', 'small outline')
    };
  else
    away = {
      state: 'warn',
      title: 'No copy on another drive',
      text: b.enabled
        ? `Automatic backups are saved on the same disk as the collection${libDrive ? ` (<b class="mono">${esc(libDrive)}</b>)` : ''}. A USB disk or second drive survives a broken disk.`
        : 'With automatic backups off, nothing is copied away from this disk. A USB disk or second drive survives a broken disk.',
      actions: btn('Choose folder…', 'auto-backup-folder', 'small')
    };
  let update: SettingsAnswer;
  if (!u) update = { state: 'busy', title: 'Checking for updates', text: 'Reading the update status…', actions: '' };
  else if (u.checking) update = { state: 'busy', title: 'Checking for updates', text: 'Asking GitHub for the newest version number…', actions: '' };
  else if (u.latest)
    update = {
      state: 'warn',
      title: `Paddock ${esc(u.latest.version)} is out`,
      text: `You have ${esc(u.current)}.${u.lastCheck ? ` Checked ${esc(updateWhen(u.lastCheck))}.` : ''} Paddock never installs anything by itself.`,
      actions: btn(icon('download') + ' Download ' + esc(u.latest.version), 'update-open', 'small primary')
    };
  else if (u.upToDate)
    update = {
      state: 'ok',
      title: 'Paddock is up to date',
      text: `You have ${esc(u.current)}, the newest version.${u.lastCheck ? ` Checked ${esc(updateWhen(u.lastCheck))}.` : ''}`,
      actions: btn('Check now', 'update-check', 'small outline')
    };
  else
    update = {
      state: 'info',
      title: u.lastError ? 'Could not check for updates' : 'Updates not checked yet',
      text: u.lastError ? esc(u.lastError) : `You have ${esc(u.current)}. Paddock only asks GitHub for the newest version number.`,
      actions: btn('Check now', 'update-check', 'small outline')
    };
  return [saved, backup, away, update];
}

function settingsCheck() {
  const answers = settingsAnswers(),
    needs = answers.filter((a) => a.state === 'warn').length,
    b = autoBackupState as (AutoBackupStatus & Partial<AutoBackupFailure>) | null,
    storage = db._view?.storage,
    drive = settingsDrive(net.sharedFile?.folder || dataPath);
  const mark = (a: SettingsAnswer) =>
    a.state === 'busy'
      ? '<span class="settings-spin" aria-hidden="true"></span>'
      : `<span class="settings-mark">${icon(a.state === 'warn' ? 'alert' : a.state === 'info' ? 'download' : 'check')}</span>`;
  const pill = needs
    ? `<span class="settings-pill warn">${needs} ${needs === 1 ? 'thing needs' : 'things need'} you</span>`
    : answers.some((a) => a.state === 'busy')
      ? '<span class="settings-pill">Checking…</span>'
      : '<span class="settings-pill ok">All good</span>';
  const facts = [
    ['Collection', esc(db.settings.name)],
    storage ? ['File', settingsSize(storage.fileBytes)] : null,
    storage && storage.freeBytes != null ? [`Free on ${esc(drive || 'this drive')}`, settingsSize(storage.freeBytes)] : null,
    b && !b.error ? ['Backups', b.enabled ? `${esc(AUTO_BACKUP_EVERY[b.every].toLowerCase())} · keep ${b.keep}` : 'off'] : null
  ].filter(Boolean) as string[][];
  return `<section class="settings-check" aria-labelledby="settings-check-title"><header><h2 id="settings-check-title">Is my data safe?</h2>${pill}</header><div class="settings-answers">${answers.map((a) => `<div class="settings-answer is-${a.state}"><div class="settings-answer-head">${mark(a)}<strong>${a.title}</strong></div><p>${a.text}</p>${a.actions ? `<div class="actions">${a.actions}</div>` : ''}</div>`).join('')}</div><footer>${facts.map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('')}</footer></section>`;
}

/** Storage as one bar: photos, records, and the rest of the file (recovery data and reusable room). */
function settingsStorageBar(storage: NonNullable<NonNullable<typeof db._view>['storage']>) {
  const file = Math.max(0, storage.fileBytes || 0),
    media = Math.min(file, Math.max(0, storage.mediaBytes || 0)),
    records = Math.min(file - media, Math.max(0, storage.metadataBytes || 0)),
    rest = Math.max(0, file - media - records),
    drive = settingsDrive(net.sharedFile?.folder || dataPath),
    part = (cls: string, n: number) => (n > 0 ? `<i class="${cls} s-${Math.max(1, Math.round((n / (file || 1)) * 20))}"></i>` : ''),
    key = (cls: string, label: string, n: number, extra = '') =>
      `<span><i class="${cls}"></i>${label} <b class="mono">${esc(settingsSize(n))}</b>${extra}</span>`;
  return (
    `<div class="settings-storage"><div class="settings-storage-head"><b class="mono">${esc(settingsSize(file))}</b><span class="muted">${storage.freeBytes != null ? `on ${esc(drive || 'this drive')}, which has <span class="mono">${esc(settingsSize(storage.freeBytes))}</span> free` : 'on this drive'}</span></div>` +
    `<div class="settings-storage-bar" role="img" aria-label="Photos and documents ${esc(settingsSize(media))}, records ${esc(settingsSize(records))}, recovery and spare room ${esc(settingsSize(rest))}">${part('is-media', media)}${part('is-records', records)}${part('is-rest', rest)}</div>` +
    `<div class="settings-storage-key">${key('is-media', 'Photos &amp; documents', media, ` · ${storage.mediaCount.toLocaleString()} ${storage.mediaCount === 1 ? 'file' : 'files'}`)}${key('is-records', 'Cars, parts, jobs &amp; history', records)}${key('is-rest', 'Recovery &amp; spare room', rest)}</div></div>`
  );
}

/** [heading, one-line description, where it is kept, body] for one section. An empty body hides it. */
function settingsSectionContent(name: string): [string, string, string, string] {
  const storage = db._view?.storage;
  switch (name) {
    case 'Backups':
      return ['Automatic backups', 'A complete copy of everything, made while you are away.', 'This computer only', autoBackupSettingsBody()];
    case 'Library file':
      return [
        'Library file',
        'The one file that is your collection.',
        net.sharedFile?.shared ? 'Shared with Timing' : '',
        sharedLibraryBody() +
          `<h3 class="mt">${clubState?.active ? 'Selected Dealership copy' : 'Current collection'}</h3>` +
          dl([
            ['Database name', db.settings.name],
            ['Version', version],
            ['Autosave', 'After every change']
          ]) +
          `<div class="actions mt">${btn(icon('edit') + ' Edit preferences', 'preferences')}</div>` +
          `<details class="settings-more"><summary>Only if you need it</summary><div class="actions mt">${btn('Export previous revision', 'backup-previous', 'outline')}</div>${net.sharedFile?.file ? '' : `<h3 class="mt">Data location</h3><div class="settings-path">${esc(dataPath)}</div>`}<p class="tiny muted mt">Portable .sfpbackup files keep records and original photos separately. Older JSON backups can still be restored. Paddock also keeps the previous saved revision inside the file, so one step back is always possible. Restoring a backup makes a recovery copy first.</p></details>`
      ];
    case 'Storage':
      return [
        'Storage usage',
        'What your collection takes up, and how much room is left.',
        '',
        storage
          ? settingsStorageBar(storage) +
            `<details class="settings-more"><summary>Only if you need it: engine figures</summary>` +
            dl([
              ['Database file', settingsSize(storage.fileBytes)],
              [
                'Unique photos & documents (encoded)',
                settingsSize(storage.mediaBytes) + ' · ' + storage.mediaCount + (storage.mediaCount === 1 ? ' asset' : ' assets')
              ],
              ['Media retained for recovery & sync', settingsSize(storage.retainedMediaBytes)],
              ['Logical collection', settingsSize(storage.logicalBytes)],
              ['Working metadata / limit', settingsSize(storage.metadataBytes) + ' / ' + settingsSize(storage.metadataLimit)],
              ['Free space on this drive', settingsSize(storage.freeBytes)]
            ]) +
            '<p class="tiny muted">The file includes records, indexes, recovery data and reusable space. Shared images are stored once. Photos and documents have no collection-wide size cap; individual file limits and available disk space still apply. Working metadata has a separate memory safeguard. Keep portable backups on another drive.</p></details>'
          : '<p class="muted">Storage details are unavailable.</p>'
      ];
    case 'Updates':
      return ['Updates', 'Only asks GitHub for the newest version number.', '', updateSettingsBody()];
    case 'Theme':
      return ['App theme', 'Colours for the whole app.', 'Saved with this collection', themeSettingsBody()];
    case 'Interface size':
      return ['Interface size', 'Text, buttons and menus together.', 'This computer, all collections', sizeSettingsBody()];
    case 'Welcome banner':
      return ['Welcome banner', 'The three lines on Overview.', 'Saved with this collection', bannerSettingsBody()];
    case 'Custom fields':
      return [
        'Custom car fields',
        'Private, and included in complete backups.',
        'Saved with this collection',
        `<p class="muted">Add the details that matter to your collection. Custom fields are private and included in complete backups. Choose the car section each one shows in, rename, reorder or delete them under Names &amp; lists › Custom fields.</p>${db.customFields.map((f) => `<div class="list-row"><strong>${esc(f.label)}</strong><span class="tiny muted">${esc(CustomFields.section(f))}</span><span class="badge">${esc(CustomFields.TYPES[f.type as keyof typeof CustomFields.TYPES] || f.type)}</span></div>`).join('') || '<p class="muted">No custom fields yet.</p>'}<div class="actions mt">${btn(icon('plus') + ' Add custom field', 'custom-add', 'primary')}${btn(icon('library') + ' Open in Names &amp; lists', 'custom-library')}</div>`
      ];
    case 'Saved views':
      return [
        'Saved views',
        'Searches, filters, columns and layout from Cars.',
        'Saved with this collection',
        db.views
          .map(
            (v) =>
              `<div class="list-row"><div><strong>${esc(v.name)}</strong><div class="tiny muted">${esc(v.query || 'All cars')} · ${esc(v.mode)}</div></div><div class="actions">${btn('Open', 'open-saved-view', 'small', v.id)}${binBtn('Remove saved view', 'delete-view', v.id)}</div></div>`
          )
          .join('') || '<p class="muted">Save a view from Cars to remember your search, usage filters, columns and layout.</p>'
      ];
    case 'Background mode':
      return ['Keep Paddock available', 'What happens when you close the window.', 'This computer only', backgroundSettingsBody()];
    case 'Integration services':
      return ['Integration services', 'Older tools and recovering a submission.', 'This computer only', renderIntegrationSettings()];
    case 'Reset':
      return [
        'Reset',
        'Start this collection again from empty.',
        '',
        `<p class="muted">Removes every car, part and record from this collection. Paddock lists what will go and asks you to confirm first. Make a backup before you reset.</p><div class="actions mt">${btn('Reset database…', 'database-reset', 'danger')}</div>`
      ];
  }
  return [name, '', '', ''];
}

function renderSettingsDesign() {
  if (!local())
    return (
      empty(
        'Settings belong to your local database',
        'Switch to your collection to change preferences and custom fields.'
      ) + btn('Open connection settings', 'connection-settings')
    );
  const active = settingsSectionName(settingsSection),
    [, items] = settingsGroupOf(active),
    answers = settingsAnswers(),
    warnBackups = answers[1].state === 'warn' || answers[2].state === 'warn',
    warnUpdates = answers[3].state === 'warn';
  const sections = items
    .map(([name]) => [name, settingsSectionContent(name)] as const)
    .filter(([, c]) => c[3]);
  const shown = new Set(sections.map(([n]) => n));
  const rail = settingsGroups
    .map(
      ([label, list]) =>
        `<div class="settings-rail-label">${esc(label)}</div>` +
        list
          .filter(([name]) => name !== 'Background mode' || net.background)
          .map(([name, ic]) => {
            const on = name === active,
              dot = (name === 'Backups' && warnBackups) || (name === 'Updates' && warnUpdates);
            return `<button type="button" data-action="settings-section" data-id="${esc(name)}" class="${on ? 'active' : ''}" aria-current="${on ? 'page' : 'false'}">${icon(ic)}<span>${esc(name)}</span>${dot ? '<span class="settings-dot" title="Needs you"></span>' : ''}</button>`;
          })
          .join('')
    )
    .join('');
  return (
    heading('Settings', 'Make SlotForge feel like your own workshop.') +
    settingsCheck() +
    `<div class="settings-layout settings-shell"><nav class="rail settings-rail" aria-label="Settings sections">${rail}</nav><div class="stack settings-content">${sections
      .map(
        ([name, [title, line, kept, body]]) =>
          `<section class="settings-sec${shown.has(name) && name === active ? ' is-current' : ''}" id="${settingsSlug(name)}"><div class="settings-sec-head"><h2>${esc(title)}</h2>${line ? `<p>${esc(line)}</p>` : ''}${kept ? `<span class="settings-kept">${esc(kept)}</span>` : ''}</div><div class="settings-sec-body">${body}</div></section>`
      )
      .join('')}</div></div>`
  );
}
