/** One member of an assembly (src/workshop.cts; BuildModel.signature). */
type AssemblyComponent = { partId: string; quantity: number; field: string; position: string };
/** A replacement recorded in an assembly's history. */
type AssemblyHistoryEntry = { date: string; removedName: string; installedName: string };
/** The photograph being chosen in an assembly window. */
type AssemblyPhotoState = { picture: string; original?: string; busy: boolean; databaseId: string; path: string };
/** What 'setup.options' returns (src/workshop.cts setupOptions). */
type WorkshopSetupOptions = { revision: number; setup: import('../types/domain.js').Setup; rows: JobStep[] };
/** What 'setup.preview' returns (src/workshop.cts). */
type WorkshopSetupPreview = {
  revision: number;
  changes: string[];
  transfers: string[];
  fields: { key: string; before: string; after: string }[];
  carName: string;
  setupName: string;
};
let partsTab = 'Stock',
  assemblyRowCount = 0,
  setupReview: { id: string; revision: number; model: WorkshopSetupOptions } | null = null,
  assemblyPhotoState: AssemblyPhotoState | null = null;
const liveAssemblies = () => db.assemblies.filter(a => !a.dismantled);
const componentLabel = (p: import('../types/domain.js').Part) =>
  p.name + (p.reference ? ' [' + p.reference + ']' : p.tracking === 'individual' ? ' [' + p.id.slice(0, 8) + ']' : '');
function assemblyVisual(a: import('../types/domain.js').Assembly) {
  return a.picture
    ? `<button type="button" class="assembly-photo-preview" data-action="assembly-photo-view" data-id="${esc(a.id)}" aria-label="View photograph of ${esc(a.name)}"><img loading="lazy" decoding="async" src="${esc(a.picture + (a.picture.startsWith('paddock-media:') ? '?thumbnail=1' : ''))}" alt="${esc(a.name)}"><span>View photograph</span></button>`
    : `<div class="assembly-photo-placeholder" aria-label="No assembly photograph">${icon('assembly')}<span class="muted tiny">No photograph</span></div>`;
}
function assemblyPhotoEditor(_photo: AssemblyPhotoState) {
  return `<section class="assembly-photo-editor mt" id="assembly-photo-editor"><h3>Assembly photograph <span class="tiny muted">(optional)</span></h3><div id="assembly-photo-preview"></div><div class="actions">${btn('Choose photograph…', 'assembly-photo-pick')}${btn('Remove photograph', 'assembly-photo-clear')}</div><p class="tiny muted">PNG, JPEG or WebP. Original quality is preserved. Up to 24 megapixels and approximately 9 MiB per file.</p><p id="assembly-photo-status" class="tiny" role="status"></p></section>`;
}
function refreshAssemblyPhoto() {
  const target = $('#assembly-photo-preview'),
    s = assemblyPhotoState;
  if (!target || !s) return;
  target.innerHTML = s.picture
    ? `<img class="assembly-photo-selection" src="${esc(s.picture + (s.picture.startsWith('paddock-media:') ? '?thumbnail=1' : ''))}" alt="Selected assembly photograph">`
    : `<p class="muted">No photograph selected. The assembly icon will be used.</p>`;
  const status = $('#assembly-photo-status');
  status.textContent = s.busy
    ? 'Checking photograph…'
    : s.original && !s.picture
      ? 'Photograph will be removed when you save.'
      : s.picture !== s.original && s.original
        ? 'The selected photograph will replace the current one when you save.'
        : '';
  for (const b of document.querySelectorAll<HTMLButtonElement>('#assembly-photo-editor button')) b.disabled = s.busy;
}
function checkAssemblyPhotoEditor(s: AssemblyPhotoState) {
  if (s.busy) throw Error('Wait for the photograph to finish checking.');
  if (db.id !== s.databaseId || dataPath !== s.path) throw Error('The collection changed. Reopen the assembly editor.');
}
async function pickAssemblyPhoto() {
  const s = assemblyPhotoState,
    editor = $('#assembly-photo-editor');
  if (!s || !editor || s.busy) return;
  s.busy = true;
  refreshAssemblyPhoto();
  try {
    const image = await api('file', 'assembly-image');
    if (image && s === assemblyPhotoState && editor.isConnected && $<HTMLDialogElement>('#dialog').open) {
      s.picture = image.data;
    }
  } finally {
    s.busy = false;
    if (s === assemblyPhotoState && editor.isConnected) refreshAssemblyPhoto();
  }
}
async function editAssemblyPhoto(id: string) {
  const plan = await api('plan', 'assembly.photo', { id });
  if (plan.dismantled) throw Error('This assembly was dismantled. Its photograph is kept in history.');
  const s = {
    picture: plan.picture || '',
    original: plan.picture || '',
    busy: false,
    databaseId: db.id,
    path: dataPath
  };
  assemblyPhotoState = s;
  modal(
    'Photograph · ' + plan.name,
    `<p class="muted">Only the photograph changes. Components and installed stock stay as they are.</p>${assemblyPhotoEditor(s)}`,
    async () => {
      checkAssemblyPhotoEditor(s);
      await change('assembly.photo', {
        id,
        expected: {
          databaseId: plan.databaseId,
          recoveryId: plan.recoveryId,
          revision: plan.revision,
          pictureHash: plan.pictureHash
        },
        picture: s.picture,
        replaceExisting: !!s.original,
        removeConfirmed: !!s.original && !s.picture
      });
    },
    'Save photograph'
  );
  refreshAssemblyPhoto();
}
function viewAssemblyPhoto(id: string) {
  const a = db.assemblies.find(a => a.id === id);
  if (!a?.picture) return;
  modal(a.name, `<img class="assembly-photo-full" src="${esc(a.picture)}" alt="${esc(a.name)}">`, null);
}
function stockEditAction(p: import('../types/domain.js').Part) {
  const a = liveAssemblies().find(a => a.components.some((c: AssemblyComponent) => c.partId === p.id));
  return a
    ? `<p class="tiny muted">Reserved in ${esc(a.name)}. Dismantle the group before editing this stock.</p>${btn('View assemblies', 'parts-tab', '', 'Assemblies')}`
    : btn('Edit part', 'edit-part', '', p.id);
}
function renderParts() {
  if (!local()) return renderStock();
  if (partsTab === 'Stock') return renderStock();
  if (partsTab === 'Build from Scratch') return renderBuild('');
  return (
    partsHeading() +
    '<div class="parts-strip">' +
    partsScopeSwitch() +
    '</div>' +
    `<div class="note info">Assembly components are reserved from your stock. Install, transfer or remove the whole group, or dismantle it to work with its parts separately.</div>` +
    (liveAssemblies().length
      ? `<div class="two-col mt">${liveAssemblies()
          .map(a =>
            panel(
              a.name,
              assemblyVisual(a) +
                `<div class="row">${badge(a.carId ? 'Installed' : 'In storage', a.carId ? 'good' : '')}<span class="muted">${esc(a.carId ? db.cars.find(c => c.id === a.carId)?.name : a.location)}</span></div>` +
                `<div class="assembly-components">${a.components
                  .map((c: AssemblyComponent) => {
                    const p = db.parts.find(p => p.id === c.partId)!;
                    return `<div class="list-row"><div><strong>${esc(componentLabel(p))}</strong><div class="tiny muted">${c.quantity} piece(s) · ${esc(techLabels[c.field] || c.position)} · ${esc(p.condition)}</div></div></div>`;
                  })
                  .join('')}</div>` +
                `<p class="prewrap muted">${esc(a.notes)}</p>${
                  a.history?.length
                    ? `<details><summary>Component replacement history (${a.history.length})</summary>${a.history
                        .slice()
                        .reverse()
                        .map(
                          (e: AssemblyHistoryEntry) => `<p class="tiny">${date(e.date)} · ${esc(e.removedName)} → ${esc(e.installedName)}</p>`
                        )
                        .join('')}</details>`
                    : ''
                }<div class="actions">${btn(a.carId ? 'Transfer…' : 'Install on car…', 'install-assembly', 'primary small', a.id)}${a.carId ? btn('Remove to storage…', 'remove-assembly', 'small', a.id) : ''}${btn('Replace component…', 'replace-assembly', 'small', a.id)}${btn(a.picture ? 'Edit photograph…' : 'Add photograph…', 'assembly-photo', 'small', a.id)}${btn('Dismantle…', 'dismantle-assembly', 'small', a.id)}</div>`
            )
          )
          .join('')}</div>`
      : empty(
          'Build your first assembly',
          'Choose components from available stock. They will remain linked as one physical group.',
          btn('Build assembly', 'add-assembly', 'primary')
        )) +
    viewPager(db._view?.list as unknown as QueryPager | undefined)
  );
}
function assemblyRow() {
  const n = assemblyRowCount++;
  return `<div class="assembly-row panel"><h3>Component ${n + 1}</h3><div class="form-grid"><label class="field">Stock<select name="component${n}"><option value="">Choose a part</option>${db.parts
    .filter(p => available(p) > 0)
    .map(p => `<option value="${p.id}">${esc(componentLabel(p))} · ${esc(p.condition)} · ${available(p)} free</option>`)
    .join(
      ''
    )}</select></label>${field('quantity' + n, 'Quantity (pieces)', 1, 'number')}<label class="field">Technical position<select name="field${n}"><option value="">Inventory only</option>${Object.entries(
    techLabels
  )
    .filter(([k]) => slotforgeDomain.componentFields.includes(k))
    .map(([k, v]) => `<option value="${k}">${esc(v)}</option>`)
    .join('')}</select></label>${field('position' + n, 'Position / description', '')}</div></div>`;
}
function createAssembly() {
  const revision = db.revision,
    photo = { picture: '', busy: false, databaseId: db.id, path: dataPath };
  assemblyPhotoState = photo;
  assemblyRowCount = 0;
  modal(
    'Build an assembly',
    `<p class="muted">Selected quantity stock is separated into a dedicated lot. Empty component rows are ignored.</p><div class="form-grid">${field('name', 'Assembly name', '')}${field('location', 'Storage location', 'Assembly storage', 'text', db.parts.map(p => p.location).filter(Boolean))}${field('notes', 'Notes', '', 'textarea')}</div>${assemblyPhotoEditor(photo)}<div id="assembly-rows">${assemblyRow()}${assemblyRow()}</div>${btn('Add component row', 'assembly-row')}`,
    async (values: Record<string, string>) => {
      const components = [];
      for (let n = 0; n < assemblyRowCount; n++)
        if (values['component' + n])
          components.push({
            partId: values['component' + n],
            quantity: Number(values['quantity' + n]),
            field: values['field' + n],
            position: values['position' + n]
          });
      checkAssemblyPhotoEditor(photo);
      await change('assembly.create', {
        name: values.name,
        location: values.location,
        notes: values.notes,
        components,
        revision,
        ...(photo.picture ? { picture: photo.picture } : {})
      });
      partsTab = 'Assemblies';
    },
    'Build assembly'
  );
  refreshAssemblyPhoto();
}
function installAssemblyDialog(id: string) {
  const a = liveAssemblies().find(a => a.id === id)!,
    revision = db.revision;
  const cars = db.cars.filter(c => slotforgeDomain.activeCar(c) && c.id !== a.carId);
  if (!cars.length) {
    toast('Add another available car first.');
    return;
  }
  modal(
    a.carId ? 'Transfer assembly' : 'Install assembly',
    `<p><strong>${esc(a.name)}</strong> · ${a.components.length} components</p>${a.carId ? `<div class="note">This removes the entire group from ${esc(db.cars.find(c => c.id === a.carId)!.name)} and records the transfer in both cars’ histories.</div>` : ''}<label class="field">Destination car<select name="carId">${cars.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label><p class="muted">Existing tracked components in the same positions must be removed first.</p><label class="check-row"><input type="checkbox" name="confirmed" required>I have physically installed this complete assembly on the selected car.</label>`,
    async (values: Record<string, string>) => change('assembly.install', { id, revision, carId: values.carId, allowTransfer: !!a.carId }),
    a.carId ? 'Record transfer' : 'Record installation'
  );
}
function removeAssemblyDialog(id: string) {
  const a = liveAssemblies().find(a => a.id === id)!,
    revision = db.revision;
  modal(
    'Remove assembly',
    `<p>Return <strong>${esc(a.name)}</strong> to storage as a complete group. Its components will be marked Used and stay reserved.</p>${field('location', 'Return location', 'Used spares')}<label class="check-row"><input name="confirmed" type="checkbox" required>I have removed the complete assembly from the car.</label>`,
    async (values: Record<string, string>) => change('assembly.remove', { id, revision, location: values.location }),
    'Record removal'
  );
}
function dismantleAssemblyDialog(id: string) {
  const a = liveAssemblies().find(a => a.id === id)!,
    revision = db.revision;
  modal(
    'Dismantle assembly',
    `<p>Dismantle <strong>${esc(a.name)}</strong>?</p><div class="note">${a.carId ? 'Its components stay installed on the car as separate parts. Remove them individually if you also take them off the car.' : 'Its components become available as separate stock in their existing locations.'} Earlier setup snapshots and installation history are preserved.</div>`,
    async () => change('assembly.dismantle', { id, revision }),
    'Dismantle group'
  );
}
async function openApplySetup(id: string) {
  const model: WorkshopSetupOptions = await api('plan', 'setup.options', { id });
  setupReview = { id, revision: model.revision, model };
  modal(
    'Apply setup · ' + model.setup.name,
    `<div class="note info">Choose the actual components you will use, then review every movement. No changes are saved until the final confirmation. If stock is missing, add it or choose an explicit substitute.</div>${model.rows.length ? model.rows.map(r => `<section class="panel mt"><h3>${esc(r.name)}</h3><p class="tiny muted">${r.kind === 'assembly' ? r.components.length + ' components · complete assembly' : r.quantity + ' piece(s) · ' + esc(techLabels[r.field] || r.position || 'Inventory only')}</p><label class="field">Use this ${r.kind === 'assembly' ? 'assembly' : 'component'}<select name="pick${r.key}"><option value="">Choose stock or an installed component</option>${r.choices.map(c => `<option value="${esc(c.value)}" ${r.selected === c.value ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label></section>`).join('') : '<p>This snapshot has no tracked inventory. Currently installed parts will be returned to used spares; assemblies will remain together in storage.</p>'}<div class="actions mt">${btn('Review changes →', 'preview-setup', 'primary')}</div>`,
    null
  );
}
async function previewSetup() {
  const selections: Record<string, string> = {};
  for (const r of setupReview!.model.rows) selections[r.key] = $<HTMLSelectElement>(`[name="pick${r.key}"]`).value;
  const payload = { id: setupReview!.id, revision: setupReview!.revision, selections };
  let preview: WorkshopSetupPreview;
  try {
    preview = await api('plan', 'setup.preview', payload);
  } catch (e) {
    $('#form-error').textContent = (e as Error).message;
    $('#form-error').hidden = false;
    return;
  }
  modal(
    'Review setup · ' + preview.setupName,
    `<p>Apply to <strong>${esc(preview.carName)}</strong>. This records the configuration you actually build; the saved snapshot remains unchanged.</p>${panel('Inventory movements', preview.changes.length ? `<ul class="review-list">${preview.changes.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '<p class="muted">No tracked inventory movements.</p>')}<div class="table-wrap mt"><table><thead><tr><th>Setting</th><th>Current</th><th>After applying</th></tr></thead><tbody>${preview.fields.map(f => `<tr><td>${esc(techLabels[f.key] || f.key)}</td><td>${esc(f.before || '—')}</td><td>${esc(f.after || '—')}</td></tr>`).join('') || '<tr><td colspan="3">Technical settings already match.</td></tr>'}</tbody></table></div>${preview.transfers.length ? `<div class="note mt"><strong>Transfers from other cars</strong><ul>${preview.transfers.map(t => `<li>${esc(t)}</li>`).join('')}</ul><label class="check-row"><input name="transfers" type="checkbox" required>I confirm these components are moving from the listed cars.</label></div>` : ''}<label class="check-row mt"><input name="confirmed" type="checkbox" required>I have made the listed physical changes and checked the resulting settings.</label><p class="tiny muted">All changes are saved together. If stock changes before saving, reopen Apply setup and review again.</p><div class="actions">${btn('← Change selections', 'apply-setup', '', payload.id)}</div>`,
    async (values: Record<string, string>) => {
      await change('setup.apply', { ...payload, confirmed: !!values.confirmed, allowTransfers: !!values.transfers });
      toast('Setup applied. Inventory and history updated.');
    },
    'Apply reviewed setup'
  );
}
