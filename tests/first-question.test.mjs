import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const take=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b));
const source=take('function scheduleTask','function startTimer')+take('function runCountdown','function handleDigit');
function setup(){
  let now=100,id=0,opens=0;
  const timers=new Map(),events={};
  const doc={hidden:false,addEventListener:(name,f)=>events[name]=f};
  const el={countdown:{classList:{add(){},remove(){}}},countdownNumber:{classList:{add(){},remove(){}}}};
  const ctx={window:doc,document:doc,el,state:{},scheduledTimeoutIds:new Set(),t:k=>k,performance:{now:()=>now},
    setTimeout(fn,ms){timers.set(++id,{fn,due:now+ms});return id},clearTimeout:i=>timers.delete(i)};
  runInNewContext(source,ctx);
  function start(){ctx.clearScheduledTasks();ctx.runCountdown(()=>opens++)}
  function advance(ms){
    const stop=now+ms;
    while(timers.size){
      const [key,task]=[...timers][0];if(task.due>stop)break;
      timers.delete(key);now=task.due;task.fn();
    }
    now=stop;
  }
  start();
  return {doc,events,timers,start,advance,opens:()=>opens,hide(hidden){doc.hidden=hidden;events.visibilitychange()},
    cancel:ctx.clearScheduledTasks};
}

test('GO freezes before first question and survives duplicate signals and stale timer',()=>{
  const x=setup();
  x.advance(3150);
  const stale=[...x.timers.values()][0].fn;
  x.hide(true);x.events.pagehide();x.advance(18000);
  assert.equal(x.opens(),0);
  x.hide(false);x.advance(1000);assert.equal(x.opens(),0);
  x.events.pageshow();x.events.pageshow();x.hide(false);stale();
  x.advance(199);assert.equal(x.opens(),0);
  x.advance(1);x.hide(false);x.advance(9000);assert.equal(x.opens(),1);
});
test('cancel and retry invalidate old callbacks even across hidden countdown',()=>{
  const x=setup();
  x.advance(830);
  const stale=[...x.timers.values()][0].fn;
  x.hide(true);x.cancel();x.hide(false);x.advance(5000);assert.equal(x.timers.size,0);
  x.hide(true);x.start();x.advance(8000);stale();x.hide(false);
  x.advance(3349);assert.equal(x.opens(),0);
  x.advance(1);assert.equal(x.opens(),1);
});
test('hidden at timer delivery before visibilitychange gates the first question',()=>{
  const x=setup();x.advance(3349);x.doc.hidden=true;x.advance(1);
  assert.equal(x.opens(),0);x.hide(false);x.advance(0);assert.equal(x.opens(),1);
});
