import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkerSession} from '../scripts/labs/hybrid-worker-transport.mjs';

function fixture(){
 const workers=[],timers=new Map();
 let seq=0;
 const session=createWorkerSession(()=>{
  const handlers=new Map();
  const worker={
   sent:[],terminated:0,
   addEventListener(type,fn){handlers.set(type,fn);},
   postMessage(msg){this.sent.push(msg);},
   emit(type,ev){handlers.get(type)?.(ev);},
   ack(result,id=this.sent.at(-1).id){this.emit('message',{data:{id,result}});},
   terminate(){this.terminated++;},
  };
  workers.push(worker);return worker;
 },{timeoutMs:100,schedule(fn,ms){assert.equal(ms,100);timers.set(++seq,fn);return seq;},cancel(t){timers.delete(t);}});
 session.attach();
 return {session,workers,timers};
}

test('one request is committed before the pause; save and resume do not duplicate it',async()=>{
 const {session:s,workers:[w],timers}=fixture();
 const first=s.send('execute',{minutes:15});s.pause();
 await assert.rejects(s.send('save'),/already in flight/);
 await assert.rejects(s.send('execute'),/already in flight/);
 w.ack({minute:15});
 assert.deepEqual(await first,{minute:15});
 assert.equal(timers.size,0);
 await assert.rejects(s.send('execute'),/paused/);
 const saved=s.send('save');w.ack({minute:15});await saved;
 s.resume();const next=s.send('execute',{minutes:15});w.ack({minute:30});
 assert.equal((await next).minute,30);
 assert.deepEqual(w.sent.map(x=>x.op),['execute','save','execute']);
});

test('a replaced worker cannot complete a current request even with its ID',async()=>{
 const {session:s,workers,timers}=fixture();const old=workers[0];
 const lost=s.send('execute');const [oldDeadline]=timers.values();s.attach();
 await assert.rejects(lost,/worker replaced/);assert.equal(old.terminated,1);
 const currentWorker=workers[1],current=s.send('restore');
 old.ack({minute:999},currentWorker.sent[0].id);oldDeadline();
 assert.equal(s.state().busy,true);
 currentWorker.ack({minute:15});assert.deepEqual(await current,{minute:15});
 assert.equal(timers.size,0);
});

test('lost acknowledgement fails closed without replay or later confirmation',async()=>{
 const {session:s,workers:[w],timers}=fixture();
 const p=s.send('execute');const [timeout]=timers.values();timeout();
 await assert.rejects(p,/response timeout/);assert.equal(w.terminated,1);assert.equal(timers.size,0);
 w.ack({minute:30});
 await assert.rejects(s.send('save'),/worker unavailable/);
 assert.equal(w.sent.length,1);
 assert.equal(s.state().closed,true);
});

test('bad matching response, post error and worker error fail closed; an idle response is ignored',async()=>{
 for(const fault of ['malformed','post','worker','message']){
  const {session:s,workers:[w],timers}=fixture();
  w.emit('message',{data:{}});assert.equal(s.state().busy,false);
  if(fault==='post')w.postMessage=()=>{throw Error('post failed');};
  const p=s.send('execute');
  if(fault==='malformed')w.ack(null);
  if(fault==='worker')w.emit('error',{});
  if(fault==='message')w.emit('messageerror',{});
  await assert.rejects(p,/malformed|post failed|worker failed/);
  assert.equal(w.terminated,1);assert.equal(timers.size,0);assert.equal(s.state().closed,true);
 }
});
