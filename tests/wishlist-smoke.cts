'use strict';
const assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
module.exports=async({win,store,js,wait,click,fill,submit,qa}: import('../types/any-tests-a.js').SmokeContext)=>{
 const checks=[],image='data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'../assets/icon.png')).toString('base64');
 const owned=store.mutate('car.save',{data:{name:'Owned racer',maker:'NSR',ownership:'Wanted',usage:['Owned only']}}).result;
 await click('[data-action="nav"][data-id="Cars"]');await wait('!!document.querySelector(".car-membership-tabs")');
 assert.equal(await js('wishlistUi'),true);assert.equal(await js('filteredCars().length'),1);
 await click('[data-action="cars-tab"][data-id="wishlist"]');assert.equal(await js('filteredCars().length'),0);assert.ok(await js('document.body.textContent.includes("Start your Wishlist")'));
 await click('[data-action="add-car"]');assert.equal(await js('document.querySelector("[name=ownership]").value'),'Wanted');
 await fill({name:'Desired <GT>',maker:'Slot.it',reference:'CA-1',model:'Vintage GT',price:'79.95',currency:'EUR',usage:'Vintage',description:'Saved research'});
 await js(`modalPhoto=${JSON.stringify(image)}`);await submit();await wait('!!carId&&!viewPendingKey');
 const wish=await js('carId');assert.notEqual(wish,owned);assert.equal(store.data.cars.find((c: import('../types/domain.js').Car)=>c.id===wish)!.collectionStatus,'wishlist'); // !: the step created these
 assert.equal(await js('!!document.querySelector("[data-action=add-work]")'),false);assert.equal(await js('!!document.querySelector(".rail [data-id=Performance]")'),false);
 assert.equal(await js('document.querySelector(".hero-photo img").alt'),'Desired <GT>');assert.equal(await js('document.querySelectorAll("gt").length'),0);
 await click('[data-action="section"][data-id="Technical & parts"]');assert.equal(await js('!!document.querySelector("[data-action=install-part]")'),false);assert.equal(await js('!!document.querySelector("[data-action=slotcar-kit]")'),true);
 await click('[data-action="edit-car"]');await click('[data-action="form-tab"][data-id="Collection"]');assert.equal(await js('document.querySelector("[name=price]").parentElement.textContent.trim()'),'Price');
 await fill({ownership:'Owned',price:'75',model:'Updated model','technical.motor':'Desired motor'});await submit();await wait('!viewPendingKey');
 const saved=store.data.cars.find((c: import('../types/domain.js').Car)=>c.id===wish)!/* the step created it */;assert.equal(saved.collectionStatus,'wishlist');assert.equal(saved.price,'75');assert.ok(saved.picture);assert.equal(saved.technical.motor,'Desired motor');
 await click('[data-action="car-more"]');assert.equal(await js('!!document.querySelector("#car-more-menu [data-action=export-car]")'),true);assert.equal(await js('!!document.querySelector("#car-more-menu [data-action=rebuild-start]")'),false);await js("closeCarMore()");
 await click('[data-action="back-cars"]');assert.equal(await js('carScope'),'wishlist');assert.equal(await js('filteredCars().length'),1);
 await click('[data-action="select-filtered"]');assert.deepEqual(await js('[...selected]'),[wish]);assert.equal(await js('!!document.querySelector("[data-action=export-selected]")'),true);
 await click('[data-action="mode"][data-id="table"]');assert.equal(await js('!!document.querySelector(".table-name")'),true);
 await click('[data-action="save-view"]');await fill({name:'Wish table'});await submit();await wait('!viewPendingKey');
 assert.equal(store.data.views[0].collectionStatus,'wishlist');
 await click('[data-action="cars-tab"][data-id="collection"]');assert.equal(await js('selected.size'),0);assert.deepEqual(await js('filteredCars().map(c=>c.id)'),[owned]);assert.equal(await js('document.querySelector("#saved-view").options.length'),1);
 await click('[data-action="cars-tab"][data-id="wishlist"]');assert.equal(await js('document.querySelector("#saved-view").options.length'),2);
 await click('[data-action="mode"][data-id="gallery"]');
 await js('(()=>{const el=document.querySelector("#saved-view");el.selectedIndex=1;el.dispatchEvent(new Event("change",{bubbles:true}));})()');await wait('!viewPendingKey&&mode==="table"');
 await js('(()=>{const el=document.querySelector("#car-search");el.value="No matching car";el.dispatchEvent(new Event("input",{bubbles:true}));})()');await wait('!viewPendingKey&&filteredCars().length===0');
 await js('(()=>{const el=document.querySelector("#car-search");el.value="";el.dispatchEvent(new Event("input",{bubbles:true}));})()');await wait('!viewPendingKey&&filteredCars().length===1');
 await click('[data-action="open-car"]');await click('[data-action="car-more"]');await click('[data-action="archive-car"]');await wait('!viewPendingKey');assert.equal(await js('filteredCars().length'),0);
 await js('document.querySelector("#archived").click()');await wait('!viewPendingKey&&filteredCars().length===1');
 await click('[data-action="open-car"]');await click('[data-action="car-more"]');await click('[data-action="archive-car"]');await wait('!viewPendingKey');
 assert.equal(store.data.cars.find((c: import('../types/domain.js').Car)=>c.id===wish)!.archived,false);assert.equal(store.data.cars.find((c: import('../types/domain.js').Car)=>c.id===wish)!.collectionStatus,'wishlist'); // !: the step created these
 checks.push('Wishlist create/edit/photo/price; membership independent of ownership; table and scoped saved views; selection, archive/restore and back navigation');
 await click('[data-action="nav"][data-id="Showroom"]');assert.deepEqual(await js('showroomCars().map(c=>c.id)'),[owned]);
 await click('[data-action="nav"][data-id="Cars"]');await click('[data-action="cars-tab"][data-id="wishlist"]');await click('[data-action="mode"][data-id="gallery"]');
 for(const theme of ['dark','light']){await js(`db.settings.theme=${JSON.stringify(theme)};render()`);await wait('!!document.querySelector(".card-photo img")&&document.querySelector(".card-photo img").naturalWidth>0');assert.equal(await js('document.documentElement.scrollWidth<=window.innerWidth'),true);assert.equal(await js('document.querySelector("#dialog").open'),false);await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await new Promise(resolve=>setTimeout(resolve,200));fs.writeFileSync(path.join(qa,'wishlist-'+theme+'.png'),(await win.webContents.capturePage()).toPNG());}
 win.setSize(960,760);await new Promise(r=>setTimeout(r,150));assert.equal(await js('document.documentElement.scrollWidth<=window.innerWidth'),true);await click('[data-action="add-car"]');assert.equal(await js('document.querySelector("#dialog").getBoundingClientRect().right<=window.innerWidth'),true);await click('[data-action="close-modal"]');win.setSize(1440,980);
 await js('wishlistUi=false;switchCarScope("collection");render()');await wait('!viewPendingKey');assert.equal(await js('!!document.querySelector(".car-membership-tabs")'),false);assert.deepEqual(await js('filteredCars().map(c=>c.id)'),[owned]);
 await js('wishlistUi=true;render()');await wait('!viewPendingKey');
 checks.push('Showroom excludes Wishlist; light/dark layouts; disabled-renderer fallback hides entry; enabled interface restored');return checks;
};
