import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const script=new URL('../scripts/profile-minute.mjs',import.meta.url);
import {fileURLToPath} from 'node:url';
function run(id,cpu=false){
 const r=spawnSync(process.execPath,['--expose-gc',fileURLToPath(script),'--worker='+id,'--minutes=60',...(cpu?['--cpu']:[])],{encoding:'utf8',timeout:30000});
 assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
}
test('isolated RAM profile preserves deterministic integrated results',()=>{
 const a=run('integrated:4:social'),b=run('integrated:4:social',true);
 assert.equal(a.fingerprint,b.fingerprint);assert.equal(a.actors,5);
 assert.equal(a.stateJsonBytes,b.stateJsonBytes);
 assert.deepEqual(a.phases.map(p=>p.name),['fixture','advance','validation','clone','serialization','load']);
 for(const m of [a.baseline,a.afterImport,a.afterRelease,...a.phases.flatMap(p=>[p.before,p.after])]){
  assert(Number.isSafeInteger(m.rss)&&m.rss>0);
  assert(Number.isSafeInteger(m.heapUsed)&&m.heapUsed>0);
  assert(m.maxRssKiB>0);
 }
 assert(b.cpu.sampleCount>0);assert(b.cpu.modules.length>0);
});
test('independent profile identifies isolated actor workload',()=>{
 const a=run('independent:4');assert.equal(a.actors,4);
 assert.equal(a.spec.kind,'independent');assert(a.stateJsonBytes>0);
});
test('profile rejects unknown fixture',()=>{
 const r=spawnSync(process.execPath,['--expose-gc',fileURLToPath(script),'--worker=unknown','--minutes=60'],{encoding:'utf8',timeout:30000});
 assert.notEqual(r.status,0);
});
