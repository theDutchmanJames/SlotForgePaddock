import type { PackageCar, Photo } from '../types/domain.js';
const { createHash }: typeof import('node:crypto') = require('node:crypto');
const { makePackage }: import('./store.cjs').StoreApi = require('./store.cjs');
// renderer/domain.js is an interface script without exported types.
const { gearRatio }: { gearRatio(pinion: unknown, gear: unknown): number | null } = require('../renderer/domain.js');
const identity = (...parts: unknown[]) => 'paddock-' + createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// Timing's version-1 file importer creates new copies and remaps class IDs.
// Only explicitly supported public fields cross this boundary; no live-link data.
/** Export options. Only photos is used: Timing's file has no setups, and wishlist cars are never exported,
 * so setups and allowWishlist (car-file options a caller may pass along) are accepted and ignored. */
type TimingExportOptions = { photos?: boolean; setups?: boolean; allowWishlist?: boolean };
function timingExport(db: import('../types/domain.js').Collection, ids: string[], options: TimingExportOptions = {}) {
  const pack = makePackage(db, ids, { photos: options.photos === true }),
    classes = new Map<string, { id: string; name: string; color: string; icon: string }>();
  const slotcars = pack.cars.map((car: PackageCar) => {
    const t = car.technical || {},
      label = (car.raceClass || '').trim();
    if (label && !classes.has(label))
      classes.set(label, { id: identity('class', db.id, label), name: label, color: '#63b9db', icon: 'car' });
    const row = {
      id: identity('car', db.id, car.id),
      name: car.name,
      brand: car.maker || '',
      manufacturer: car.marque || '',
      model: car.model || car.name,
      scale: car.scale || '',
      raceClass: label ? classes.get(label)!.id : '',
      motor: t.motor || '',
      tyres: t.rearTyres || '',
      gearing: gearRatio(t.pinion, t.gear) !== null ? `${Number(t.pinion)}/${Number(t.gear)}` : '',
      weight: t.weight || '',
      picture: car.picture || '',
      extraPictures: (car.photos || []).map((p: Photo) => p.data),
      custom: {}
    };
    return row;
  });
  return {
    format: 'slotforge-timing-export',
    fileVersion: 1,
    app: 'SlotForge Paddock',
    appVersion: require('../package.json').version,
    exported: new Date().toISOString(),
    items: { raceclasses: [...classes.values()], slotcars },
    customFields: {}
  };
}
const api = { timingExport };
module.exports = api;
export type TimingExport = typeof api;
