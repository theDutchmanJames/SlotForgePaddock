let overviewDraft: any = null;
const overviewPanelTitles = { details: 'Car details', configuration: 'Current configuration' };
function overviewFieldLabel(key: any) {
  return (
    ({ gearing: 'Gearing', gearRatio: 'Gear ratio', raceClass: 'Class', tech_weight: 'Weight' } as Record<string, string>)[key] || columnLabel(key)
  );
}
function overviewFieldValue(c: any, key: any) {
  if (key === 'gearing') {
    const t = c.technical || {};
    return t.pinion || t.gear ? (t.pinion || '—') + ' / ' + (t.gear || '—') : '';
  }
  if (key === 'gearRatio') return slotforgeDomain.gearRatioText(c.technical?.pinion, c.technical?.gear);
  const value = OverviewLayout.value(c, key);
  if (Array.isArray(value)) return value.join(', ');
  if (key === 'tech_weight' && String(value).trim())
    return /^\d+(?:[.,]\d+)?$/.test(String(value).trim()) ? value + ' g' : value;
  return String(value);
}
function renderOverviewPanel(c: any, section: any) {
  // Shared cars use the standard public presentation; local layout choices stay private.
  const keys = OverviewLayout.read(local() ? db.settings : null)[section],
    title = (overviewPanelTitles as any)[section];
  return `<section class="panel section-panel overview-details-panel" data-overview-panel="${section}"><div class="panel-heading"><h2>${icon(uiPanelIcon(title))}${title}</h2>${local() ? btn(icon('edit') + ' Choose fields', 'overview-fields', 'small ghost', section) : ''}</div><div class="panel-content">${keys.length ? dl(keys.map((k: any) => [k === 'price' && slotforgeDomain.isWishlist(c) ? 'Price' : overviewFieldLabel(k), overviewFieldValue(c, k)])) : '<p class="muted">No fields selected. Choose fields to personalise this panel.</p>'}${section === 'configuration' ? btn('View technical details ' + icon('next'), 'section', 'small ghost', 'Technical & parts') : ''}</div></section>`;
}
function overviewEditorBody() {
  return faBody(faContext('overview'));
}
function editOverviewFields(section: any) {
  if (!local() || !Object.hasOwn(overviewPanelTitles, section)) return;
  overviewDraft = { section, layout: OverviewLayout.read(db.settings), revision: db.revision };
  modal(
    'Choose fields · ' + (overviewPanelTitles as any)[section],
    `<div id="overview-fields-editor">${overviewEditorBody()}</div>`,
    async () => {
      await change('settings.save', { revision: overviewDraft.revision, overviewLayout: overviewDraft.layout });
      overviewDraft = null;
    },
    'Save layout'
  );
  faOpen();
}
function overviewAction(action: any, id?: any) {
  if (action === 'overview-fields') {
    editOverviewFields(id);
    return true;
  }
  if (!['overview-add', 'overview-remove', 'overview-up', 'overview-down', 'overview-defaults'].includes(action))
    return false;
  if (!overviewDraft || !$('#overview-fields-editor')) return true;
  const keys = overviewDraft.layout[overviewDraft.section],
    index = Number(id);
  if (action === 'overview-add') {
    const key = $('#overview-field-add')?.value;
    if (
      keys.length < 16 &&
      !keys.includes(key) &&
      OverviewLayout.fields(collectionMeta.columns, overviewDraft.section).some((f: any) => f.key === key)
    )
      keys.push(key);
  }
  if (action === 'overview-remove' && Number.isInteger(index) && index >= 0 && index < keys.length)
    keys.splice(index, 1);
  if (action === 'overview-up' || action === 'overview-down') {
    const target = index + (action === 'overview-up' ? -1 : 1);
    if (Number.isInteger(index) && index >= 0 && index < keys.length && target >= 0 && target < keys.length)
      [keys[index], keys[target]] = [keys[target], keys[index]];
  }
  if (action === 'overview-defaults')
    overviewDraft.layout[overviewDraft.section] = [...OverviewLayout.defaults[overviewDraft.section]];
  keepFocus(() => ($('#overview-fields-editor').innerHTML = overviewEditorBody()));
  return true;
}
