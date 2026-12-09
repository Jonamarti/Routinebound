import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gameEntryUrl} from '../web/ui/game-entry.mjs';
import {minuteSaveKey} from '../web/minute-lab.mjs';
import {normalKey,debugKey} from '../web/debug/core.mjs';
const read=name=>readFileSync(new URL('../web/'+name,import.meta.url),'utf8');

test('default entry selects minute engine under local and project paths',()=>{
 assert.equal(gameEntryUrl('http://localhost:8080/'),'http://localhost:8080/minute.html');
 assert.equal(gameEntryUrl('https://example.test/Routinebound/'),'https://example.test/Routinebound/minute.html');
 assert.equal(gameEntryUrl('https://example.test/Routinebound/index.html'),'https://example.test/Routinebound/minute.html');
});
test('existing debug links and explicit hourly mode preserve queries and fragments',()=>{
 assert.equal(gameEntryUrl('https://example.test/Routinebound/?debug=1#dev'),'https://example.test/Routinebound/hourly.html?debug=1#dev');
 assert.equal(gameEntryUrl('https://example.test/Routinebound/index.html?mode=hourly'),'https://example.test/Routinebound/hourly.html?mode=hourly');
 assert.equal(gameEntryUrl('https://example.test/Routinebound/?debug=0&mode=minute'),'https://example.test/Routinebound/minute.html?debug=0&mode=minute');
});
test('arbitrary query values cannot redirect outside the game directory',()=>{
 const url=new URL(gameEntryUrl('https://example.test/Routinebound/?mode=https%3A%2F%2Felsewhere.test'));
 assert.equal(url.origin,'https://example.test');assert.equal(url.pathname,'/Routinebound/minute.html');
});
test('root has fallback links and starts neither game adapter directly',()=>{
 const index=read('index.html');
 assert.match(index,/src="game-entry\.mjs"/);
 assert.match(index,/href="minute\.html"/);assert.match(index,/href="hourly\.html\?debug=1"/);
 assert.doesNotMatch(index,/src="(?:app|minute-lab-entry)\.mjs"/);
});
test('legacy and granular pages retain explicit navigation and the correct adapters',()=>{
 const hourly=read('hourly.html'),minute=read('minute.html');
 assert.match(hourly,/src="app\.mjs"/);assert.match(hourly,/href="minute\.html"/);
 assert.match(minute,/src="minute-lab-entry\.mjs"/);
 assert.match(minute,/href="hourly\.html"/);assert.match(minute,/href="hourly\.html\?debug=1"/);
 assert.doesNotMatch(minute,/href="index\.html"/);
});
test('hourly, hourly debug and granular saves have independent keys',()=>{
 assert.equal(minuteSaveKey,'routinebound-minute-lab-v2');
 assert.equal(normalKey,'routinebound-v1');assert.equal(debugKey,'routinebound-debug-v1');
 assert.equal(new Set([minuteSaveKey,normalKey,debugKey]).size,3);
});
test('browser entry uses replace with a project-relative target',async()=>{
 const original=globalThis.location;let target=null;
 try{
  globalThis.location={href:'https://example.test/Routinebound/?debug=1',replace:url=>{target=url;}};
  await import('../web/game-entry.mjs?test=debug');
  assert.equal(target,'https://example.test/Routinebound/hourly.html?debug=1');
 }finally{
  if(original===undefined)delete globalThis.location;else globalThis.location=original;
 }
});
