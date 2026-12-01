'use strict';
// The smoke window is created hidden, and a hidden window cannot hold keyboard focus. Steps that
// depend on focus (full screen, an input keeping focus across a redraw) then fail whenever another
// app is in front, which is usual while a developer keeps working. focusWindow shows and focuses
// the window for such a step.
// The window stays shown afterwards, as full screen leaves it: hiding it again makes Electron
// discard the page frame after full screen and makes later screenshots wait forever.
async function focusWindow(win: import('electron').BrowserWindow): Promise<void> {
  if (!win.isVisible()) win.show();
  win.focus();
  for (let i = 0; i < 40 && !win.isFocused(); i++) await new Promise(r => setTimeout(r, 50));
  if (!win.isFocused()) throw Error('The test window could not take keyboard focus.');
}
module.exports = { focusWindow };
export type WindowFocusApi = { focusWindow: typeof focusWindow };
