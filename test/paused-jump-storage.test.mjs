import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_MINUTE} from '../web/domain/clock.mjs';
import {createPausedJumpStorage} from '../web/ui/paused-jump-storage.mjs';

function fixture() {
 const data=new Map();
 const getStorage=()=>({setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k)??null,removeItem:k=>data.delete(k)});
 return {data,getStorage};
}
test('only the exact committed save is eligible for explicit resume in this tab',async()=>{
 const {data,getStorage}=fixture();
 const a=createPausedJumpStorage({getStorage});
 await a.remember('{"minute":4}',60,4);
 assert.equal(data.size,1);
 const next=createPausedJumpStorage({getStorage});
 assert.equal(await next.restore('{"minute":4}',4),60);
 assert.equal(await next.restore('{"minute":4,"different":true}',4),null);
 assert.equal(await createPausedJumpStorage(fixture()).restore('{"minute":4}',4),null);
 for(const target of [-1,4,MAX_MINUTE+1,60.5]){
  await a.remember('{"minute":4}',target,4);
  assert.equal(await next.restore('{"minute":4}',4),null);
 }
});
test('unavailable storage, malformed and stale values fail closed',async()=>{
 const throws=()=>{throw new Error('test denied');};
 const denied=createPausedJumpStorage({getStorage:throws});
 await denied.remember('saved',30,1);
 assert.equal(await denied.restore('saved',1),null);
 const {data,getStorage}=fixture();const ok=createPausedJumpStorage({getStorage});
 await ok.remember('saved',30,1);
 data.set([...data.keys()][0],'malformed');
 assert.equal(await ok.restore('saved',1),null);
});
test('reset or new activity invalidates already computing metadata',async()=>{
 const {data,getStorage}=fixture();
 let resolve;
 const a=createPausedJumpStorage({getStorage,digest:()=>new Promise(r=>resolve=r)});
 const progress=a.remember('saved',30,1);
 a.discard();resolve('stale');await progress;
 assert.equal(data.size,0);
});
test('a hung verification releases the pause target as unavailable',async()=>{
 const f=fixture(),normal=createPausedJumpStorage(f);
 await normal.remember('saved',30,1);
 const delayed=createPausedJumpStorage({...f,restoreDeadlineMs:5,digest:()=>new Promise(()=>{})});
 assert.equal(delayed.canRestore(1),true);
 assert.equal(await delayed.restore('saved',1),null);
});
