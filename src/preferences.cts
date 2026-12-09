import type { Banner, BannerLine, Settings } from '../types/domain.js';
// Scripts shared with the interface (their types are written out here).
type ThemeModel = {
  /** [key, name] */
  THEMES: [string, string][];
  /** [key, name, where it is used] */
  COLORS: [string, string, string][];
  hex6(value: unknown): string;
  customOf(settings: { customColors?: unknown }): Record<string, string>;
};
/** A car list column (collection.cjs metadata()); the overview may show each of them. */
type Column = { key: string };
type OverviewLayoutModel = { validate(layout: unknown, columns: Column[]): void };
const Theme: ThemeModel = require('../renderer/theme.js');
const OverviewLayout: OverviewLayoutModel = require('../renderer/overview-layout.js');
const brandLogos: import('./brand-logos.cjs').BrandLogosApi = require('./brand-logos.cjs');
const check = (ok: unknown, message: string): void => {
  if (!ok) throw Error(message);
};
function validate(settings: Settings, columns: Column[] = []) {
  if (settings.overviewLayout !== undefined) OverviewLayout.validate(settings.overviewLayout, columns);
  if (settings.showroomFeaturedId !== undefined)
    check(
      typeof settings.showroomFeaturedId === 'string' &&
        (!settings.showroomFeaturedId || /^[a-zA-Z0-9_-]{1,100}$/.test(settings.showroomFeaturedId)),
      'Invalid spotlight car.'
    );
  check(
    Theme.THEMES.some(([key]) => key === settings.theme),
    'Invalid theme.'
  );
  if (settings.customColors !== undefined) {
    const colors = settings.customColors;
    check(colors && typeof colors === 'object' && !Array.isArray(colors), 'Invalid custom colours.');
    for (const [key] of Theme.COLORS)
      check(typeof colors[key] === 'string' && !!Theme.hex6(colors[key]), 'Choose a valid colour for ' + key + '.');
  }
  if (settings.brandLogos !== undefined) brandLogos.validate(settings.brandLogos);
  if (settings.banner !== undefined) {
    const banner = settings.banner;
    check(banner && typeof banner === 'object' && !Array.isArray(banner), 'Invalid welcome banner.');
    for (const [key, max] of [
      ['line1', 120],
      ['line2', 200],
      ['line3', 500]
    ] as [BannerLine, number][])
      check(
        typeof banner[key] === 'string' &&
          banner[key].trim() &&
          banner[key].length <= max &&
          !/[\r\n]/.test(banner[key]),
        'Enter banner ' + key + ' as one line (maximum ' + max + ' characters).'
      );
  }
}
// What a settings save may send over IPC; every field is checked before it is kept.
type SettingsPayload = {
  overviewLayout?: Record<string, string[]>;
  showroomFeaturedId?: string;
  theme?: string;
  customColors?: Record<string, string>;
  banner?: Banner | null;
  /** One brand's logo to keep, or { value, remove: true } (src/brand-logos.cjs). */
  brandLogo?: Parameters<import('./brand-logos.cjs').BrandLogosApi['save']>[1];
};
function save(settings: Settings, p: SettingsPayload, columns: Column[] = []) {
  if (p.overviewLayout !== undefined) {
    OverviewLayout.validate(p.overviewLayout, columns);
    settings.overviewLayout = structuredClone(p.overviewLayout);
  }
  if (p.showroomFeaturedId !== undefined) settings.showroomFeaturedId = p.showroomFeaturedId;
  if (p.theme !== undefined) settings.theme = p.theme;
  if (p.customColors !== undefined) {
    validate({ ...settings, customColors: p.customColors }, columns);
    settings.customColors = Theme.customOf({ customColors: p.customColors });
  }
  if (p.banner === null) delete settings.banner;
  else if (p.banner !== undefined) {
    validate({ ...settings, banner: p.banner }, columns);
    settings.banner = Object.fromEntries((['line1', 'line2', 'line3'] as const).map(k => [k, p.banner![k].trim()])) as Banner;
  }
  if (p.brandLogo !== undefined) brandLogos.save(settings, p.brandLogo, new Date().toISOString());
  validate(settings, columns);
}
const api = { validate, save };
module.exports = api;
export type Preferences = typeof api;
