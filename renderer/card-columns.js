// @ts-check
'use strict';
// How many car cards a row holds on the Cars page and in the Showroom (2–6), chosen by the
// viewer and remembered on this computer. A narrow window still uses fewer, so cards never
// get too small; the cards scale their title and text to their own width (card-columns.css).
const CardColumns = (() => {
  const OPTIONS = [2, 3, 4, 5, 6];
  const DEFAULTS = { cars: 4, showroom: 3 };
  const key = kind => 'paddock-per-row-' + kind;
  function get(kind) {
    try {
      const n = Number(localStorage.getItem(key(kind)));
      if (OPTIONS.includes(n)) return n;
    } catch {}
    return DEFAULTS[kind] || 4;
  }
  function set(kind, n) {
    if (!OPTIONS.includes(n) || !Object.hasOwn(DEFAULTS, kind)) return false;
    try {
      localStorage.setItem(key(kind), String(n));
    } catch {}
    return true;
  }
  // The page allows no inline styles: the number is a data attribute the stylesheet reads.
  const style = kind => `data-per-row-n="${get(kind)}"`;
  // The control: "Per row" with one small button per choice.
  function control(kind) {
    const now = get(kind);
    return `<span class="per-row-control" role="group" aria-label="Cars per row"><span class="per-row-label">Per row</span>${OPTIONS.map(n => `<button type="button" data-action="per-row" data-id="${kind}:${n}" aria-pressed="${n === now}" title="${n} cars per row">${n}</button>`).join('')}</span>`;
  }
  // Applies a new choice to the grid on screen without redrawing the page.
  function apply(kind) {
    const n = get(kind);
    /** @type {NodeListOf<HTMLElement>} */
    const grids = document.querySelectorAll(`[data-per-row="${kind}"]`),
      buttons = document.querySelectorAll(`[data-action="per-row"][data-id^="${kind}:"]`);
    for (const grid of grids) grid.dataset.perRowN = String(n);
    for (const b of /** @type {NodeListOf<HTMLElement>} */ (buttons))
      b.setAttribute('aria-pressed', String(b.dataset.id === kind + ':' + n));
  }
  return { OPTIONS, DEFAULTS, get, set, style, control, apply };
})();
if (typeof module === 'object') module.exports = CardColumns;
