'use strict';
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict'),
  { focusWindow }: import('./support/window-focus.cjs').WindowFocusApi = require('./support/window-focus.cts');
// Showroom presentation, TV broadcast look: caption, timing tower or spec sheet, controls that
// appear on mouse movement, the progress line, the red wipe to the next car, and a correct hint.
// Uses the preview photos in .qa/showroom-preview when present (git-ignored); otherwise a plain picture.
module.exports = async ({ win, store, js, wait, click, fill, qa }: import('../types/any-tests-a.js').SmokeContext) => {
  const checks = [];
  const capture = async (name: string) => {
    win.webContents.invalidate();
    await new Promise(r => setTimeout(r, 500));
    fs.writeFileSync(
      path.join(qa, name),
      (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()
    );
  };
  const picture = (file: string) => {
    const full = path.join(qa, 'showroom-preview', file);
    return fs.existsSync(full)
      ? 'data:image/jpeg;base64,' + fs.readFileSync(full).toString('base64')
      : 'data:image/svg+xml;base64,' +
          Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#7a2027"/></svg>'
          ).toString('base64');
  };
  const usage = ['Broadcast QA'];
  const ids = [
    {
      name: 'Viper SR-T',
      maker: 'ScaleAuto',
      scale: '1:32',
      picture: picture('car-1.jpg'),
      usage,
      technical: { motor: 'SC-0011b', chassis: 'R-Series Double in-Flex', motorLayout: 'Anglewinder', gear: '27' },
      realHistory: {
        team: 'SRT Motorsports',
        event: 'Sahlen’s Six Hours of The Glen',
        year: '2014',
        drivers: 'Bomarito · Wittmer · Goossens',
        raceNumber: '93',
        finish: '3rd GTLM · 13th overall',
        history:
          'For the 2014 IMSA Tudor United SportsCar Championship, Chrysler Group reintegrated the SRT brand back into Dodge, renaming the factory race cars ahead of the Six Hours of The Glen.'
      }
    },
    {
      name: 'BMW M1',
      maker: 'Sideways',
      scale: '1:32',
      picture: picture('car-2.jpg'),
      usage,
      technical: { motor: '25K King Evo', rearTyres: 'Stock' },
      realHistory: {
        team: 'AC München',
        event: 'Spezial-Tourenwagen-Trophy, Nürburgring',
        year: '1988',
        drivers: 'Hans Holnburger',
        raceNumber: '2',
        finish: '2nd',
        history: 'Hans Holnburger’s No. 2 BMW M1 Turbo in Holnburger Wurst colours during the 1988 season.'
      }
    }
  ].map(data => store.mutate('car.save', { data }).result as string);
  win.setSize(1600, 1000);
  // The Overview's latest car in the same look (the BMW was saved last).
  await js("(async()=>{page='Overview';carId=null;await loadView();render()})()");
  await wait('!!document.querySelector(".home-feature.tvb-garage .tvb-name")&&!viewPendingKey');
  assert.equal(await js('document.querySelector(".tvb-garage .tvb-name").textContent'), 'BMW M1');
  assert.equal(await js('document.querySelector(".tvb-garage .tvb-num").textContent'), '2');
  await capture('garage-dark.png');
  await new Promise(r => setTimeout(r, 1500));
  await capture('garage-dark.png');
  checks.push('the Overview shows the latest car in the broadcast look');
  // The car page (Race weekend): side panel, broadcast hero with the photo, cards.
  await js(`(async()=>{page='Cars';carId=${JSON.stringify(ids[1])};section='Overview';await loadView();render()})()`);
  await wait('!!document.querySelector(".car-race .car-hero .hero-photo img")&&!viewPendingKey');
  assert.equal(await js('document.querySelector(".car-side h1").textContent'), 'BMW M1');
  assert.equal(await js('document.querySelector(".car-hero .tvb-num").textContent'), '2');
  assert.ok(await js('!!document.querySelector(".car-side-nav [data-action=section][data-id=History] em")'));
  await capture('car-page-dark.png');
  await new Promise(r => setTimeout(r, 1500));
  await capture('car-page-dark.png');
  await js('document.querySelector(".overview-racing-history").scrollIntoView({block:"start"})');
  await capture('car-page-cards.png');
  await js('scrollTo(0,0)');
  await js(`db.settings.theme='light';document.documentElement.dataset.theme='light';render()`);
  await new Promise(r => setTimeout(r, 1200));
  await capture('car-page-light.png');
  await js(`db.settings.theme='dark';document.documentElement.dataset.theme='dark';render()`);
  checks.push('the car page shows the side panel, the broadcast hero with the photo and the cards');
  await js(`(async()=>{page='Showroom';showroom.context='';await loadView()})()`);
  await wait('!!document.querySelector(".showroom-hero")&&!viewPendingKey');
  // The cover in the same look: the photo fills the banner, the caption sits on it.
  await js(
    `(async()=>{showroom.preferences.cover={...showroom.preferences.cover,mode:'fixed',carId:${JSON.stringify(ids[1])}};await loadView()})()`
  );
  await wait('!!document.querySelector(".showroom-hero.tvb-cover .tvb-name")&&!viewPendingKey');
  assert.equal(await js('document.querySelector(".tvb-cover .tvb-name").textContent'), 'BMW M1');
  assert.equal(await js('document.querySelector(".tvb-cover .tvb-num").textContent'), '2');
  assert.ok(
    await js(
      '(()=>{const h=document.querySelector(".tvb-cover").getBoundingClientRect(),p=document.querySelector(".tvb-cover .showroom-hero-photo").getBoundingClientRect();return Math.abs(h.width-p.width)<2&&Math.abs(h.height-p.height)<2})()'
    ),
    'the cover photo fills the whole banner'
  );
  // A hidden test window paints a large photo late: paint once, wait, then take the picture.
  await capture('cover-dark.png');
  await new Promise(r => setTimeout(r, 1500));
  await capture('cover-dark.png');
  await js(`db.settings.theme='light';document.documentElement.dataset.theme='light';render()`);
  await capture('cover-light.png');
  await new Promise(r => setTimeout(r, 1500));
  await capture('cover-light.png');
  await js(`db.settings.theme='dark';document.documentElement.dataset.theme='dark';render()`);
  checks.push('the Showroom cover fills the banner with the photo and shows the broadcast caption');
  // Full screen and keyboard focus need a focused window (see support/window-focus.cts).
  await focusWindow(win);
  const key = (keyCode: string) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    if (keyCode === 'Enter') win.webContents.sendInputEvent({ type: 'char', keyCode: String.fromCharCode(13) });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
  };
  await click('[data-action="showroom-presentation"]');
  await fill({ source: 'usage', layout: 'history', seconds: '8' });
  await js(`document.querySelector('[name="source"]').dispatchEvent(new Event('change',{bubbles:true}))`);
  await js(
    `[...document.querySelectorAll('#dialog [name^="usage-"]')].forEach(el=>{el.checked=el.closest('label').textContent.includes('Broadcast QA')})`
  );
  // Start it from the keyboard, as a keyboard user would: the browser then shows the automatic focus on
  // Close as keyboard focus, which must still not wake the controls.
  await js(`document.querySelector('#modal-form button[type=submit]').focus()`);
  key('Enter');
  await wait('!!showroom.viewer&&document.querySelector("#showroom-viewer.broadcast")');
  // The presentation lists cars by name: the BMW first, then the Viper.
  assert.deepEqual(await js('showroomSequence().map(c=>c.id)'), [ids[1], ids[0]]);
  const text = (sel: string) => js<string>(`document.querySelector('#showroom-viewer ${sel}')?.textContent||''`);
  assert.equal(await text('.tvb-name'), 'BMW M1');
  assert.equal(await text('.tvb-num'), '2');
  assert.match(await text('.tvb-when'), /1988 · Spezial/);
  assert.match(await text('.tvb-count'), /CAR 01 \/ 02/);
  assert.match(await text('.tvb-tower-head h3'), /Spec sheet/);
  assert.match(await text('.tvb-hint'), /Next car in 8 seconds/);
  assert.equal((await text('.tvb-hint')).includes('$' + '{'), false);
  assert.equal(await js('document.querySelector("#showroom-viewer").classList.contains("tvb-awake")'), false);
  assert.equal(await js('!!document.querySelector("#showroom-viewer .tvb-controls :focus-visible")'), false);
  assert.equal(await js('document.activeElement.dataset.action'), 'showroom-close');
  // Moving with Tab does wake them.
  key('Tab');
  await new Promise(r => setTimeout(r, 150));
  assert.equal(await js('document.querySelector("#showroom-viewer").classList.contains("tvb-awake")'), true);
  await js('document.activeElement.blur()');
  await wait('!document.querySelector("#showroom-viewer").classList.contains("tvb-awake")');
  // A hidden test window only runs the slide-in while it paints: paint once, then take the picture.
  await capture('broadcast-showing.png');
  await new Promise(r => setTimeout(r, 1200));
  await capture('broadcast-showing.png');
  checks.push('the presentation shows the broadcast caption, race number, car count, spec sheet and a correct hint');

  // Controls appear on mouse movement and hide again.
  await js(`document.querySelector('#showroom-viewer').dispatchEvent(new MouseEvent('mousemove',{bubbles:true}))`);
  await new Promise(r => setTimeout(r, 400));
  // The controls show while the viewer is awake (a hidden test window may not have run the fade yet).
  assert.equal(await js('document.querySelector("#showroom-viewer").classList.contains("tvb-awake")'), true);
  await capture('broadcast-controls.png');
  await new Promise(r => setTimeout(r, 2800));
  assert.equal(await js('document.querySelector("#showroom-viewer").classList.contains("tvb-awake")'), false);
  checks.push('controls appear while the mouse moves and hide after it stops');

  // Timing figures, when the car has raced.
  await js(
    `db._view.viewerTiming={races:4,bestLapMs:5350.6,averageLapMs:5692.2,validLaps:37,distanceM:290.4};renderShowroomViewer()`
  );
  assert.match(await text('.tvb-tower-head h3'), /On track/);
  assert.match(await text('.tvb-row.best .tvb-v'), /5\.351 s/);
  await capture('broadcast-timing.png');
  checks.push('the timing tower shows races, best and average lap when the car has Timing races');

  // Pause, then the wipe to the next car.
  await click('#showroom-viewer [data-action="showroom-toggle-play"]');
  assert.match(await text('.tvb-live'), /Paused/);
  assert.equal(await js('showroom.timer'), null);
  // The presentation may already have moved on by itself, so work out the next car from where it is.
  const next = await js<{ id: string; name: string }>(
    '(()=>{const l=showroomSequence(),i=l.findIndex(c=>c.id===showroom.viewer.id);return l[(i+1)%l.length]})()'
  );
  const moving = js(`showroomAction('showroom-next')`);
  await new Promise(r => setTimeout(r, 250));
  // Read the wipe in one go: the view may redraw while it runs.
  const wipe = await js(
    '(()=>{const w=document.querySelector("#showroom-viewer .tvb-wipe.in");return w?w.querySelector("strong").textContent:null})()'
  );
  assert.equal(wipe, next.name);
  await moving;
  await wait(`document.querySelector('#showroom-viewer .tvb-name')?.textContent===${JSON.stringify(next.name)}`);
  assert.equal(await js('showroom.viewer.id'), next.id);
  // A still of the wipe for the screenshot (the real one only lasts half a second).
  await js(
    `(()=>{const w=document.querySelector('#showroom-viewer .tvb-wipe');w.querySelector('strong').textContent='Next car';w.classList.remove('out');w.classList.add('hold')})()`
  );
  await capture('broadcast-wipe.png');
  await js(`document.querySelector('#showroom-viewer .tvb-wipe').classList.remove('hold')`);
  await new Promise(r => setTimeout(r, 700));
  await js(`db.settings.theme='light';document.documentElement.dataset.theme='light';renderShowroomViewer()`);
  await capture('broadcast-light.png');
  await js(`db.settings.theme='dark';document.documentElement.dataset.theme='dark';renderShowroomViewer()`);
  checks.push('pause shows "Paused"; moving to the next car runs the red wipe naming it');

  await click('#showroom-viewer [data-action="showroom-close"]');
  await wait('!document.querySelector("#showroom-viewer").open');
  for (const id of ids)
    store.mutate('car.delete', {
      id,
      revision: store.data.revision,
      confirmed: true,
      confirmName: store.data.cars.find((c: import('../types/domain.js').Car) => c.id === id)!.name // fixture has it
    });
  await js("(async()=>{await loadView();page='Overview';render()})()");
  win.setSize(1440, 980);
  return checks;
};
