import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const src=html.slice(html.indexOf('const START_COUNT_SLUG = "kodomo_demo_tokechau";'),html.indexOf('return createKodomoStartHandoff(win);'));
const expose=vm.runInNewContext(src+'\ncreateKodomoStartHandoff');
const prefix='kodomo_demo_tokechau:play-start-handoff:v1:';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const at=Date.parse('2026-12-09T14:59:59Z');
const raw=i=>JSON.stringify({startedAt:at+i,legacyAttempted:false});
function fixture(write,arr=[[prefix+a,raw(0)],[prefix+b,raw(1)]],lockRequest){
 const rows=new Map(arr),events=[],timers=[];let clock=at,loads=0;
 const win={navigator:{onLine:true,locks:lockRequest?{request:lockRequest}:undefined},localStorage:{get length(){return rows.size;},key:i=>[...rows.keys()][i]??null,
  getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)},
  addEventListener(){},dispatchEvent:e=>events.push(e),setTimeout:(_f,d)=>{timers.push(d);return 1;},clearTimeout(){}};
 const handoff=expose(win,{enabled:true,now:()=>clock,load:async()=>{loads++;return {PLAY_START_DURABLE_HANDOFF:1,recordPlayStart:write};}});
 return {rows,handoff,timers,move:ms=>{clock=at+ms;},loads:()=>loads};
}
for(const throws of [false,true])test('a '+(throws?'throw':'negative receipt')+' cannot stop the following start',async()=>{
 const calls=[];
 const f=fixture(async (slug,p)=>{
   calls.push([slug,p.id,p.startedAt]);
   if(p.id===a){if(throws)throw Error('deferred');return false;}
   return true;
 });
 await f.handoff.flush();
 assert.deepEqual(calls,[['kodomo_demo_tokechau',a,at],['kodomo_demo_tokechau',b,at+1]]);
 assert.equal(f.rows.get(prefix+a),raw(0));
 assert.equal(f.rows.has(prefix+b),false);
});
test('a concurrent different value is not deleted after handing off the earlier receipt',async()=>{
 let release, entered;
 const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
 const f=fixture(async()=>{entered();await gate;return true;},[[prefix+a,raw(0)]]);
 await started;
 f.rows.set(prefix+a,raw(12));
 release();
 await f.handoff.flush();
 assert.equal(f.rows.get(prefix+a),raw(12));
});

test('a valid module is reused across retrying one deferred start',async()=>{
 let accepted=false;
 const f=fixture(async()=>accepted,[[prefix+a,raw(0)]]);
 await f.handoff.flush();
 assert.ok(f.rows.has(prefix+a));
 accepted=true;
 f.move(40000);
 await f.handoff.flush();
 assert.equal(f.rows.has(prefix+a),false);
 assert.equal(f.loads(),1);
});

test('a synchronous storage denial falls back to the durable receiver with the same ID and time',async()=>{
 const offered=[];
 const receiver=async()=>false;
 receiver.durable=async (slug,data)=>{offered.push([slug,data.id,data.startedAt]);return true;};
 const f=fixture(receiver,[[prefix+a,raw(0)]]);
 await f.handoff.flush();
 assert.deepEqual(offered,[['kodomo_demo_tokechau',a,at]]);
 assert.equal(f.rows.has(prefix+a),false);
});

test('reopening does not recreate a saved start transferred while a different tab held the lock',async()=>{
 let release, entered, sent=0;
 const ready=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
 const lock=async (_key,_opts,callback)=>{entered();await hold;return callback({});};
 const f=fixture(()=>{sent++;return true;},[[prefix+a,raw(0)]],lock);
 await ready;
 f.rows.delete(prefix+a);
 release();
 await f.handoff.flush();
 assert.equal(sent,0);
 assert.equal(f.rows.has(prefix+a),false);
});

test('a new start added while one handoff is in flight is not lost from the next drain',async()=>{
 let release, entered;
 const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r),calls=[];
 const f=fixture(async(_slug,p)=>{
  calls.push([p.id,p.startedAt]);
  if(p.id===a){entered();await gate;return false;}
  return true;
 },[[prefix+a,raw(0)]]);
 await ready;
 f.move(2000);
 f.handoff.record(b);
 release();
 await f.handoff.flush();
 assert.deepEqual(calls,[[a,at],[b,at+2000]]);
 assert.equal(f.rows.get(prefix+a),raw(0));
 assert.equal(f.rows.has(prefix+b),false);
});
