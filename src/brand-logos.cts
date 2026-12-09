'use strict';
// Car brand logos (Settings.brandLogos): one picture per car brand (the marque field), shown on every car of that
// brand. The window turns an upload (SVG, PNG, JPEG or WebP) into PNG pictures before saving, so only photos
// are stored here, checked like car photos.
import type { BrandLogo, Settings } from '../types/domain.js';
const encoding: import('./json-encoding.cjs').JsonEncodingApi = require('./json-encoding.cjs');
const BACKGROUNDS = ['clear', 'asis', 'plate'] as const;
const MAX_LOGOS = 500,
  MAX_PICTURE = 4 * 1024 * 1024;
const check = (ok: unknown, message: string): void => {
  if (!ok) throw Error(message);
};
/** How brands are matched: spaces at the ends and letter case do not count. */
const key = (value: unknown) => String(value ?? '').trim().toLowerCase();
function picture(value: unknown, required: boolean) {
  check(typeof value === 'string' && value.length <= MAX_PICTURE, 'Use a logo smaller than 3 MB.');
  check(!required || value, 'Choose a logo picture.');
  check(encoding.isPhoto(value), 'Use a PNG, JPEG or WebP logo picture.');
  return value as string;
}
/** Checks a stored logo list; throws on anything a save could not have written. */
function validate(list: unknown) {
  check(Array.isArray(list) && list.length <= MAX_LOGOS, 'Invalid brand logos.');
  const seen = new Set<string>();
  for (const logo of list as BrandLogo[]) {
    check(logo && typeof logo === 'object' && !Array.isArray(logo), 'Invalid brand logo.');
    check(typeof logo.value === 'string' && logo.value.trim() && logo.value.length <= 160, 'Invalid brand logo name.');
    check(!seen.has(key(logo.value)), 'A car brand has two logos.');
    seen.add(key(logo.value));
    picture(logo.picture, true);
    if (logo.dark !== undefined) {
      check(logo.dark && typeof logo.dark === 'object' && !Array.isArray(logo.dark), 'Invalid dark logo.');
      picture(logo.dark.picture, true);
    }
    check(BACKGROUNDS.includes(logo.background), 'Invalid brand logo background.');
    if (logo.updated !== undefined) check(typeof logo.updated === 'string' && logo.updated.length <= 40, 'Invalid date.');
  }
}
/** What settings.save may send: a logo to keep for a brand, or `remove: true` to take it away. */
type LogoPayload = { value?: unknown; picture?: unknown; dark?: { picture?: unknown } | null; background?: unknown; remove?: unknown };
function save(settings: Settings, p: LogoPayload, now: string) {
  check(p && typeof p === 'object' && !Array.isArray(p), 'Invalid brand logo.');
  check(typeof p.value === 'string' && p.value.trim() && p.value.length <= 160, 'Enter the car brand.');
  const value = (p.value as string).trim(),
    rest = ((settings.brandLogos as BrandLogo[] | undefined) || []).filter(l => key(l.value) !== key(value));
  if (p.remove === true) {
    if (rest.length) settings.brandLogos = rest;
    else delete settings.brandLogos;
    return;
  }
  check(BACKGROUNDS.includes(p.background as BrandLogo['background']), 'Choose how the logo background is shown.');
  const logo: BrandLogo = {
    value,
    picture: picture(p.picture, true),
    background: p.background as BrandLogo['background'],
    updated: now
  };
  if (p.dark) {
    check(typeof p.dark === 'object' && !Array.isArray(p.dark), 'Invalid dark logo.');
    logo.dark = { picture: picture(p.dark.picture, true) };
  }
  check(rest.length < MAX_LOGOS, 'A collection can keep up to ' + MAX_LOGOS + ' brand logos.');
  settings.brandLogos = [...rest, logo];
}
/** A brand renamed or merged in Names & lists keeps its logo; when merging into a brand with a logo, that one stays. */
function rename(settings: Settings, from: string, to: string) {
  const list = settings.brandLogos as BrandLogo[] | undefined;
  if (!list?.length || key(from) === key(to)) {
    const same = list?.find(l => key(l.value) === key(from));
    if (same) same.value = to;
    return;
  }
  const source = list.find(l => key(l.value) === key(from));
  if (!source) return;
  if (list.some(l => key(l.value) === key(to))) settings.brandLogos = list.filter(l => l !== source);
  else source.value = to;
}
const api = { validate, save, rename, key, BACKGROUNDS };
module.exports = api;
export type BrandLogosApi = typeof api;
