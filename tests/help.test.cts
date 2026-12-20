'use strict';
// Help & Guides: every page, car section and main tab has an article, and the articles hang together.
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
type Topic={id: string;title: string;note: string;body: string;words?: string;related?: string[];here?: string[];open?: string[];group: {id: string}};
const Help: {all: Topic[];groups: {id: string;topics: Topic[]}[];at(...places: string[]): string;search(q: string): Topic[]}=require('../renderer/help-articles.js');
const source=(name: string)=>fs.readFileSync(path.join(__dirname,'../renderer',name),'utf8');
/** The quoted names in a list in the interface's source. */
const names=(file: string,from: RegExp)=>{const m=from.exec(source(file));assert.ok(m,file+' has the list');return [...m[1].matchAll(/'([^']+)'/g)].map(x=>x[1]);};
const pages=()=>[...names('app.ts',/const navs = \[([\s\S]*?)\];/),'Review'];

test('every page, car section, workshop tab and settings section has its own article',()=>{
 assert.ok(pages().length>=12);
 for(const page of pages())assert.ok(Help.at(page),page);
 const sections=Object.keys(Object.fromEntries(Help.all.flatMap(t=>(t.here||[]).filter(h=>h.startsWith('Car: ')).map(h=>[h.slice(5),1]))));
 for(const section of ['Overview','Identity & ownership','Technical & parts','Real Car History','Setups','Maintenance','Performance','Photos & documents','History'])assert.ok(sections.includes(section),'Car: '+section);
 for(const tab of names('inventory.ts',/function toolboxTabs\(\)[\s\S]*?(\[[^\]]+\])/))assert.ok(Help.at('Workshop: '+tab),'Workshop: '+tab);
 const groups=/const settingsGroups[^=]*= \[([\s\S]*?)\n\];/.exec(source('settings-page.ts'));assert.ok(groups);
 const settings=[...groups[1].matchAll(/\['([^']+)', '[a-z]+'\]/g)].map(x=>x[1]);assert.ok(settings.length>=12);
 for(const section of settings)assert.ok(Help.at('Settings: '+section),'Settings: '+section);
 assert.equal(Help.at('Cars: nothing like this','Cars'),'manage','an unknown tab falls back to its page');assert.equal(Help.at('Nowhere'),'');
});

test('articles have unique names and places, real links and no inline styles or handlers',()=>{
 const ids=Help.all.map(t=>t.id),places=Help.all.flatMap(t=>t.here||[]);
 assert.equal(new Set(ids).size,ids.length);assert.equal(new Set(places).size,places.length,'one article per place');
 for(const t of Help.all){
  assert.ok(t.title&&t.note.length>20&&t.body.length>60,t.id);
  for(const r of t.related||[])assert.ok(ids.includes(r)&&r!==t.id,t.id+' → '+r);
  if(t.open)assert.ok(pages().includes(t.open[0]),t.id+' opens '+t.open[0]);
  assert.doesNotMatch(t.body+t.note,/style=|onclick|<script|—/,t.id);
  for(const tag of ['b','p','ol','ul','li','h4'])assert.equal((t.body.match(new RegExp('<'+tag+'[ >]','g'))||[]).length,(t.body.match(new RegExp('</'+tag+'>','g'))||[]).length,t.id+' <'+tag+'>');
 }
 for(const id of [...source('help.ts').matchAll(/^  \['[^\n]*, '([a-z-]+)'\],?$/gm)].map(x=>x[1]))assert.ok(ids.includes(id),'first step '+id);
});

test('search finds articles by title, plain words and accents',()=>{
 assert.equal(Help.search('backups')[0].id,'backups');assert.equal(Help.search('WISHLIST')[0].id,'wishlist');
 assert.ok(Help.search('phone photo').some(t=>t.id==='portal'));assert.ok(Help.search('tyrès').length);
 assert.deepEqual(Help.search('  '),[]);assert.deepEqual(Help.search('zzzz'),[]);
});
