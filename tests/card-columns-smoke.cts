'use strict';
const fs: typeof import('node:fs') = require('node:fs'),
  path: typeof import('node:path') = require('node:path'),
  assert: typeof import('node:assert/strict') = require('node:assert/strict');
// Cars per row: Cars defaults to 4 and the Showroom to 3 on a wide window; the viewer can pick
// 2–6; a narrow window shows fewer; card titles scale with the card width.
module.exports=async({ win, store, js, wait, click, qa }: import('../types/any-tests-a.js').SmokeContext)=> {
  const checks = [];
  const capture = async (name: string) => {
    win.webContents.invalidate();
    await new Promise(r => setTimeout(r, 600));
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
  const photos = ['car-0.jpg', 'car-1.jpg', 'car-2.jpg'].map(picture);
  const ids = Array.from(
    { length: 8 },
    (_, i) =>
      store.mutate('car.save', {
        data: { name: 'Per row QA ' + (i + 1), maker: 'NSR', scale: '1:32', picture: photos[i % 3] }
      }).result as string
  );
  await js(
    "(()=>{try{localStorage.removeItem('paddock-per-row-cars');localStorage.removeItem('paddock-per-row-showroom')}catch{}})()"
  );
  // How many cards share the first row of a grid.
  const firstRow = (selector: string) =>
    js<number>(
      `(()=>{const cards=[...document.querySelectorAll(${JSON.stringify(selector)})];if(!cards.length)return 0;const top=cards[0].getBoundingClientRect().top;return cards.filter(c=>Math.abs(c.getBoundingClientRect().top-top)<2).length})()`
    );
  const titleSize = (selector: string) =>
    js<number>(`parseFloat(getComputedStyle(document.querySelector(${JSON.stringify(selector)})).fontSize)`);
  win.setSize(1600, 1000);
  await js("(async()=>{page='Cars';carId=null;mode='gallery';query='Per row QA';await loadView();render()})()");
  await wait('document.querySelectorAll(".car-grid.per-row .car-card").length>=8&&!viewPendingKey');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await firstRow('.car-grid.per-row > .car-card'), 4, 'Cars shows 4 per row by default');
  const at4 = await titleSize('.car-grid.per-row .car-title');
  // A hidden test window can show an old frame first: paint once, then take the picture.
  await capture('per-row-cars-4.png');
  await capture('per-row-cars-4.png');
  await click('[data-action="per-row"][data-id="cars:6"]');
  await new Promise(r => setTimeout(r, 200));
  assert.equal(await firstRow('.car-grid.per-row > .car-card'), 6);
  const at6 = await titleSize('.car-grid.per-row .car-title');
  await click('[data-action="per-row"][data-id="cars:2"]');
  await new Promise(r => setTimeout(r, 200));
  assert.equal(await firstRow('.car-grid.per-row > .car-card'), 2);
  const at2 = await titleSize('.car-grid.per-row .car-title');
  assert.ok(at2 > at4 && at4 > at6, `titles scale with the card: ${at2} > ${at4} > ${at6}`);
  await capture('per-row-cars-2.png');
  await click('[data-action="per-row"][data-id="cars:6"]');
  assert.equal(await js("localStorage.getItem('paddock-per-row-cars')"), '6');
  // A narrow window shows fewer than chosen, never cards smaller than the minimum.
  win.setSize(900, 1000);
  await new Promise(r => setTimeout(r, 400));
  const narrow = await firstRow('.car-grid.per-row > .car-card');
  assert.ok(narrow >= 1 && narrow < 6, 'narrow window shows fewer: ' + narrow);
  assert.ok(
    await js('document.querySelector(".car-grid.per-row .car-card").getBoundingClientRect().width>=188'),
    'cards keep their minimum width'
  );
  win.setSize(1600, 1000);
  // The choice is kept after a redraw.
  await js('render()');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await firstRow('.car-grid.per-row > .car-card'), 6);
  checks.push('Cars shows 4 per row by default, keeps the chosen 2–6, fewer on narrow windows; titles scale');

  await js("(async()=>{page='Showroom';showroom.context='';showroom.query='Per row QA';await loadView();render()})()");
  await wait('document.querySelectorAll(".showroom-grid.per-row .showroom-card").length>=8&&!viewPendingKey');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await firstRow('.showroom-grid.per-row > .showroom-card'), 3, 'Showroom shows 3 per row by default');
  await js('document.querySelector(".showroom-grid").scrollIntoView({block:"start"})');
  await capture('per-row-showroom-3.png');
  await click('[data-action="per-row"][data-id="showroom:5"]');
  await new Promise(r => setTimeout(r, 200));
  assert.equal(await firstRow('.showroom-grid.per-row > .showroom-card'), 5);
  await js('document.querySelector(".showroom-grid").scrollIntoView({block:"start"})');
  await capture('per-row-showroom-5.png');
  checks.push('the Showroom shows 3 per row by default and keeps its own choice');

  await js(
    "(()=>{try{localStorage.removeItem('paddock-per-row-cars');localStorage.removeItem('paddock-per-row-showroom')}catch{}showroom.query=''})()"
  );
  for (const id of ids)
    store.mutate('car.delete', {
      id,
      revision: store.data.revision,
      confirmed: true,
      confirmName: store.data.cars.find((c: import('../types/domain.js').Car)=> c.id === id)!.name
    });
  await js("(async()=>{query='';page='Overview';carId=null;await loadView();render()})()");
  win.setSize(1440, 980);
  return checks;
};
