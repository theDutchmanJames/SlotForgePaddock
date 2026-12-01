(function (root) {
  const componentFields = [
    'body',
    'chassis',
    'motor',
    'pod',
    'pinionPart',
    'gearPart',
    'frontAxle',
    'rearAxle',
    'frontBearings',
    'rearBearings',
    'frontWheels',
    'rearWheels',
    'frontTyres',
    'rearTyres',
    'guide',
    'braids',
    'wiring',
    'lights',
    'chip',
    'magnets',
    'ballast',
    'suspension',
    'fasteners'
  ];
  function today(date = new Date()) {
    return (
      date.getFullYear() +
      '-' +
      String(date.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(date.getDate()).padStart(2, '0')
    );
  }
  function displayDate(value: string | null | undefined) {
    if (!value) return '—';
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T12:00:00' : value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
      : 'Invalid date';
  }
  // A reminder is the newest maintenance record per car and task with a next due date
  // and/or a lap interval (nextDueLaps). lapStatus {driven,interval,reached} is added by the
  // main process when laps were counted; without it only the interval is known.
  function reminderDue(e: SlotforgeDomainReminder, day = today()) {
    return !!(e.lapStatus?.reached || (e.nextDue && e.nextDue <= day));
  }
  function reminders(events: readonly SlotforgeDomainReminder[], day = today()) {
    const latest = new Map<string, SlotforgeDomainReminder>();
    for (const e of events.filter(e => e.type === 'maintenance')) {
      const key = e.carId + '|' + (e.task || e.title).trim().toLowerCase(),
        prior = latest.get(key);
      const rank = (x: SlotforgeDomainReminder) => (x.performedDate || x.date.slice(0, 10)) + '|' + x.date;
      if (!prior || rank(e) > rank(prior)) latest.set(key, e);
    }
    const left = (e: SlotforgeDomainReminder) => (e.lapStatus ? e.lapStatus.interval - e.lapStatus.driven : Infinity);
    return [...latest.values()]
      .filter(e => e.nextDue || e.nextDueLaps)
      .sort(
        (a, b) =>
          Number(reminderDue(b, day)) - Number(reminderDue(a, day)) ||
          (a.nextDue || '9999-12-31').localeCompare(b.nextDue || '9999-12-31') ||
          left(a) - left(b)
      );
  }
  /** "12 Dec 2026", "420 of 500 laps", or both joined with "or". */
  function reminderText(e: SlotforgeDomainReminder) {
    const parts = [];
    if (e.nextDue) parts.push(displayDate(e.nextDue));
    if (e.nextDueLaps)
      parts.push(
        e.lapStatus
          ? `${e.lapStatus.driven.toLocaleString()} of ${e.lapStatus.interval.toLocaleString()} laps`
          : `after ${Number(e.nextDueLaps).toLocaleString()} laps`
      );
    return parts.join(' or ');
  }
  function gearRatio(pinion: unknown, gear: unknown) {
    const teeth = (value: unknown) =>
      typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
    const p = teeth(pinion),
      g = teeth(gear);
    return Number.isSafeInteger(p) && Number.isSafeInteger(g) && p > 0 && g > 0 ? g / p : null;
  }
  function gearRatioText(pinion: unknown, gear: unknown) {
    const ratio = gearRatio(pinion, gear);
    return ratio === null ? '' : ratio.toFixed(3).replace(/(\.\d{2})0$/, '$1') + ':1';
  }
  const isWishlist = (car: { collectionStatus?: unknown } | null | undefined) => car?.collectionStatus === 'wishlist';
  const activeCar = (car: { archived?: unknown; collectionStatus?: unknown } | null | undefined) => !!car && !car.archived && !isWishlist(car);
  const api = {
    isWishlist,
    activeCar,
    componentFields,
    today,
    displayDate,
    reminders,
    reminderDue,
    reminderText,
    gearRatio,
    gearRatioText
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.slotforgeDomain = api;
})(globalThis);
