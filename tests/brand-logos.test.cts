const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),os: typeof import('node:os')=require('node:os'),path: typeof import('node:path')=require('node:path');
const {Store,migrate,makePackage}: import('../src/store.cjs').StoreApi=require('../src/store.cjs');
type S=import('../types/any-tests-a.js').Store;
const png='data:image/png;base64,'+fs.readFileSync(path.join(__dirname,'../assets/icon.png')).toString('base64');
const act=(s: S,a: import('../types/mutate.js').MutateAction,p={})=>s.mutate(a,{revision:s.data.revision,...p}).result;
const logos=(s: S)=>(s.data.settings.brandLogos||[]) as import('../types/domain.js').BrandLogo[];
function fixture(t: import('node:test').TestContext){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-logos-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return new Store(path.join(dir,'db.sqlite'));}

test('a brand logo is saved once for the brand, survives reopening, and is replaced or removed by brand name',(t)=>{
 const s=fixture(t),id=act(s,'car.save',{data:{name:'NSR Mercedes-AMG GT3',marque:'Mercedes-AMG'}});
 act(s,'settings.save',{brandLogo:{value:' Mercedes-AMG ',picture:png,dark:{picture:png},background:'clear'}});
 assert.equal(logos(s).length,1);assert.equal(logos(s)[0].value,'Mercedes-AMG');assert.equal(logos(s)[0].picture,png);assert.equal(logos(s)[0].dark!.picture,png);
 const media=new (require('../src/media-registry.cjs').RendererMedia)(),shown=JSON.stringify(media.project({settings:s.data.settings}));assert.equal(shown.includes('data:image'),false,'the window gets media links, not picture data');assert.equal((shown.match(/paddock-media:/g)||[]).length,2);
 for(const deferred of [false,true]){const reopened=new Store(s.file,{deferred});const l=reopened.data.settings.brandLogos as import('../types/domain.js').BrandLogo[];assert.equal(l.length,1);assert.equal(String(l[0].picture),png);}
 act(s,'settings.save',{brandLogo:{value:'mercedes-amg',picture:png,background:'plate'}});
 assert.equal(logos(s).length,1,'the same brand in other letter case replaces its logo');assert.equal(logos(s)[0].background,'plate');assert.equal(logos(s)[0].dark,undefined);
 assert.equal(JSON.stringify(makePackage(s.data,[id as string])).includes('brandLogos'),false,'a car file does not carry the collection logos');
 act(s,'settings.save',{brandLogo:{value:'Mercedes-AMG',remove:true}});
 assert.equal(s.data.settings.brandLogos,undefined);
});

test('bad logos are refused and leave the collection unchanged',(t)=>{
 const s=fixture(t);
 for(const brandLogo of [{value:'',picture:png,background:'clear'},{value:'X',picture:'',background:'clear'},{value:'X',picture:'data:image/svg+xml;base64,PHN2Zy8+',background:'clear'},{value:'X',picture:png,background:'glow'},{value:'X'.repeat(161),picture:png,background:'clear'},'Porsche']){
  const before=s.snapshot();assert.throws(()=>act(s,'settings.save',{brandLogo}));assert.deepEqual(s.snapshot(),before);}
 const bad=s.snapshot();bad.settings.brandLogos=[{value:'A',picture:png,background:'clear'},{value:'a',picture:png,background:'clear'}];assert.throws(()=>migrate(bad),/two logos/);
});

test('renaming or merging a car brand in Names & lists keeps its logo',(t)=>{
 const s=fixture(t);act(s,'car.save',{data:{name:'One',marque:'Mercedes'}});act(s,'car.save',{data:{name:'Two',marque:'Mercedes-AMG'}});act(s,'car.save',{data:{name:'Three',marque:'Porsche'}});
 act(s,'settings.save',{brandLogo:{value:'Mercedes',picture:png,background:'clear'}});
 act(s,'choice.rename',{field:'marque',from:'Mercedes',to:'Mercedes-Benz',updateCars:true,confirmed:true});
 assert.deepEqual(logos(s).map(l=>l.value),['Mercedes-Benz']);
 act(s,'settings.save',{brandLogo:{value:'Mercedes-AMG',picture:png,background:'plate'}});
 act(s,'choice.rename',{field:'marque',from:'Mercedes-Benz',to:'Mercedes-AMG',updateCars:true,confirmed:true});
 assert.deepEqual(logos(s).map(l=>[l.value,l.background]),[['Mercedes-AMG','plate']],'merging into a brand with a logo keeps that logo');
 act(s,'choice.rename',{field:'marque',from:'Porsche',to:'Porsche AG',updateCars:true,confirmed:true});
 assert.deepEqual(logos(s).map(l=>l.value),['Mercedes-AMG'],'a brand without a logo gains none');
});
