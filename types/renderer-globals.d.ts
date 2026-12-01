// Globals the interface gets from outside its own scripts. Globals the scripts declare themselves
// (db, page, render, loadView and so on) are already visible to each other: the renderer project
// checks all scripts as one shared scope, as index.html loads them.

interface Window {
  /** The bridge to the main process (src/preload.cjs). */
  slotforge: import('./ipc.js').SlotforgeBridge;
}
