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

const runSource=[
  take('let state = createInitialState()', 'function showScreen('),
  take('function updateHud()', 'function createPlayStartHandoffForGame('),
  take('function startQuestion(', 'function totalFailedAttempts('),
  'globalThis.read=()=>({state,inputLocked,lastResult});'
].join('\n');

// Actual Q1, input, timer, score and finish closures; simulated geometry and no transport.
function game(width){
  let now=100,seq=0,blocked='',calls=0;
  const timers=new Map(),frames=new Map(),events={},keys=[],starts=[];
  const rect=(left,top,w,h)=>({left,top,width:w,height:h,right:left+w,bottom:top+h});
  const dummy=()=>({style:{},classList:{add(){},remove(){}},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},appendChild(){},
    addEventListener(k,fn){this[k]=fn},contains(n){return this===n}});
  const el=Object.fromEntries(('homeNameInput countdown countdownNumber questionCountText scoreText feedbackText '+
    'equationText answerInputText backspaceButton timerText currentPenaltyText timerFill').split(' ').map(k=>[k,dummy()]));
  el.homeNameInput.value='Test';
  el.equationText.getBoundingClientRect=()=>rect(10,120,width-20,blocked==='equation'||blocked==='reflow'&&el.equationText.textContent!=='…'?0:44);
  el.keypad={set innerHTML(v){keys.length=0},querySelectorAll:()=>keys,appendChild(b){
    const i=keys.length;keys.push(b);
    b.getBoundingClientRect=()=>rect(10+55*(i%5),i<5?280:340,50,blocked==='size'&&i===9?0:50);
  }};
  const doc={hidden:false,createElement:dummy,addEventListener:(k,f)=>events[k]=f,
    elementFromPoint(x,y){
      if(y<200)return el.equationText;
      const i=Math.floor((x-10)/55)+(y>=340?5:0);
      return blocked==='covered'&&i===9?null:keys[i];
    }};
  const ctx={document:doc,window:doc,innerWidth:width,innerHeight:568,el,performance:{now:()=>now},
    getComputedStyle:()=>({visibility:'visible',opacity:'1'}),
    setTimeout(fn,ms){timers.set(++seq,{fn,due:now+ms});return seq},clearTimeout:i=>timers.delete(i),
    requestAnimationFrame(fn){frames.set(++seq,fn);return seq},cancelAnimationFrame:i=>frames.delete(i),
    setInterval(fn){ctx.interval=fn;return ++seq},clearInterval(){ctx.interval=null},
    t:k=>k,TOTAL_QUESTIONS:10,QUESTION_LIMIT_MS:10000,TRANSITION_MS:620,
    saveDisplayName:n=>n,clearResultImage(){},showScreen(){},renderResult(){},resetResultRanking(){},
    prepareResultImage(){},updateBestScoreDisplay(){},loadResultRanking(){},async autoSubmitScore(){calls++;return false},
    playStartHandoff:{record(){starts.push(now)}}};
  runInNewContext(runSource,ctx);
  function next(){
    assert.equal(timers.size,1);const [[id,t]]=timers;timers.delete(id);now=t.due;t.fn();
  }
  function start(){ctx.startNewGame();for(let i=0;i<4;i++)next()}
  function frame(){assert.equal(frames.size,1);const [[id,fn]]=frames;frames.delete(id);now+=16;fn(now)}
  function hide(v){doc.hidden=v;events.visibilitychange()}
  return {ctx,el,keys,starts,events,frames,timers,next,start,frame,hide,calls:()=>calls,now:()=>now,
    block:v=>blocked=v,advance:ms=>{now+=ms}};
}
for(const width of [320,402])test('actual playable question, time and replay at '+width,()=>{
  const g=game(width),{ctx,el,keys,starts,events,frames,next,start,frame,hide}=g;
  g.block('equation');start();
  assert.equal(starts.length,0,'GO with an empty question box is not a start');
  for(const why of ['equation','size','covered','reflow']){
    g.block(why);frame();keys[0].click();
    assert.equal(keys[0]['aria-disabled'],'true');assert.equal(keys[0].tabIndex,-1);
    assert.equal(frames.size,0,'do not poll layout every frame');next();
    assert.equal(ctx.read().state.currentInput,'');assert.equal(ctx.read().state.questionStartedAt,0);
    assert.equal(ctx.read().state.hasQuestionStarted,false);assert.equal(starts.length,0);
    assert.equal(ctx.interval??null,null);assert.equal(el.equationText.textContent,'…');
  }
  g.block('');keys[0].disabled=true;frame();assert.equal(starts.length,0);keys[0].disabled=false;next();
  const [stale]=frames.values();hide(true);events.pagehide();g.advance(12000);
  hide(false);stale();assert.equal(frames.size,0);events.pageshow();events.pageshow();
  stale();assert.equal(starts.length,0);g.block('');frame();
  const s=ctx.read().state;assert.equal(s.questionStartedAt,g.now());assert.deepEqual(starts,[g.now()]);
  assert.equal(keys[0]['aria-disabled'],undefined);assert.equal(keys[0].tabIndex,0);
  assert.equal(el.equationText.textContent,s.currentQuestion.expression);ctx.interval();assert.equal(s.timeoutCount,0);
  g.advance(10000);ctx.interval();assert.equal(s.timeoutCount,1);assert.equal(s.score,-130);next();
  for(let i=1;i<10;i++){
    for(const digit of String(s.currentQuestion.answer))keys.find(k=>k.textContent===digit).click();
    next();
  }
  assert.equal(s.correctCount,9);assert.equal(s.score,1670);assert.equal(g.calls(),1);
  start();const [abandoned]=frames.values();ctx.retireGame();
  assert.equal(ctx.read().lastResult.reachedQuestion,0);assert.equal(g.calls(),1);
  start();abandoned();assert.equal(starts.length,1);frame();assert.equal(starts.length,2);
  assert.equal(starts[1],g.now());assert.equal(ctx.read().state.submitName,'Test');
  const question=ctx.read().state.currentQuestion;
  const wrong=String(question.answer).replace(/^./,n=>String((Number(n)+1)%10));
  for(const digit of wrong)keys.find(k=>k.textContent===digit).click();
  next();assert.equal(ctx.read().state.currentQuestion,question);
  assert.equal(ctx.read().state.wrongCount,1);assert.equal(starts.length,2);
});

test('small visual viewport: real scroll reachability required, blocked retry stops on leave',()=>{
  const {start,ctx,el,keys,events,frame,frames,timers,starts,hide}=game(320);
  const view=ctx.window.visualViewport={width:320,height:160,offsetTop:0,offsetLeft:0};
  start();
  const controls=[...keys,el.equationText];
  for(const node of controls)node.scrollIntoView=()=>{};
  frame();assert.deepEqual(starts,[]);assert.equal(frames.size,0);
  const [stale]=timers.values();hide(true);assert.equal(timers.size,0);
  for(const node of controls)node.scrollIntoView=()=>{view.offsetTop=node.getBoundingClientRect().top};
  hide(false);stale.fn();assert.equal(frames.size,1);frame();
  assert.equal(starts.length,1);assert.equal(view.offsetTop,120);
});
