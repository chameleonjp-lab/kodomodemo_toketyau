import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
assert.ok(process.env.PUBLIC_RUNTIME, 'Pass the actual Pages artifact directory');
const staged=resolve(process.env.PUBLIC_RUNTIME);
const official='https://chameleonjp-lab.github.io';
const prefix='/kodomodemo_toketyau/';
const mockLab='/chameleonjp_lab/play-start.js';
const assets=new Set(['index.html','social-card-v1.jpg']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
try {
 const context=await browser.newContext({viewport:{width:402,height:700},locale:'ja-JP',serviceWorkers:'block'});
 await context.routeWebSocket(/.*/,socket=>socket.close());
 await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==official || route.request().method()!=='GET')return route.abort();
   if(url.pathname===mockLab)return route.fulfill({contentType:'text/javascript',body:
     'export const PLAY_START_DURABLE_HANDOFF=1; export async function recordPlayStart(slug,row) { window.fixtureReceipts ??= []; window.fixtureReceipts.push({slug,...row}); return true; }'});
   if(!url.pathname.startsWith(prefix))return route.abort();
   const name=url.pathname.slice(prefix.length)||'index.html';
   if(!assets.has(name))return route.abort();
   const contentType=name.endsWith('.js')?'text/javascript':name.endsWith('.jpg')?'image/jpeg':'text/html; charset=utf-8';
   return route.fulfill({contentType,body:await readFile(resolve(staged,name))});
 });
 const page=await context.newPage();
 page.setDefaultTimeout(3500);
 await page.clock.install({time:new Date('2026-12-09T14:59:54Z')});
 await page.goto(official+prefix);
 const received=()=>page.evaluate(()=>window.fixtureReceipts??[]);
 assert.deepEqual(await received(),[],'loading the actual home does not count a start');
 const start=async (button,expected)=>{
   await page.locator(button).click();
   await page.clock.runFor(50);
   assert.equal(await page.locator('#countdown.show').isVisible(),true,'countdown is active');
   assert.equal((await received()).length,expected-1,'countdown does not count');
   await page.clock.runFor(4150);
   assert.equal(await page.locator('#countdown.show').count(),0,'the countdown finished');
   await page.waitForFunction(n=>(window.fixtureReceipts??[]).length>=n,expected,{timeout:1500})
    .catch(()=>assert.fail('playable game did not forward its real start'));
   const rows=await received();
   assert.equal(rows.length,expected,'one receipt per real start');
   const item=rows.at(-1);
   assert.equal(item.slug,'kodomo_demo_tokechau');
   assert.equal(item.mode,'default');
   assert.equal(item.requireBatch,undefined,'do not enable new intake');
   assert.match(item.id,uuid);
   assert.ok(Number.isSafeInteger(item.startedAt));
   return item;
 };
 await page.locator('#startButton').click();
 await page.clock.runFor(50);
 assert.equal(await page.locator('#countdown.show').isVisible(),true);
 assert.equal((await received()).length,0);
 await page.reload();
 await page.clock.runFor(4500);
 assert.equal((await received()).length,0,'reloading during countdown does not count');
 const first=await start('#startButton',1);
 const firstQuestion=(await page.locator('#questionCountText').textContent()).trim();
 assert.match(firstQuestion,/1\s*\/\s*10/);
 const equation=/^(\d+)\s*([+-])\s*(\d+)$/.exec((await page.locator('#equationText').textContent()).trim());
 assert.ok(equation,'first question is visibly answerable');
 const answer=Number(equation[1])+(equation[2]==='+'?1:-1)*Number(equation[3]);
 for(const digit of String(answer)) await page.locator('#keypad').getByText(digit,{exact:true}).click();
 await page.clock.runFor(800);
 assert.match((await page.locator('#questionCountText').textContent()).trim(),/2\s*\/\s*10/);
 assert.equal((await received()).length,1,'the second question is not a separate play');
 await page.locator('#retireButton').click();
 await page.locator('#retryButton').waitFor({state:'visible'});
 assert.equal((await received()).length,1,'result or retirement does not count');
 const second=await start('#retryButton',2);
 assert.notEqual(second.id,first.id,'replay gets a different identity');
 assert.ok(second.startedAt>first.startedAt);
 await page.clock.runFor(500);
 assert.equal((await received()).length,2);
 console.log('Packaged Chromium: home/countdown/reload 0, first playable question 1, question 2 and retirement unchanged, replay +1 with new UUID; receiver mocked.');
 // Reuse the same packaged game with real layout. Text enlargement is not iPhone pinch zoom.
 for(const [width,height,font] of [[320,568,100],[568,200,150]]){
   await page.setViewportSize({width,height});
   await page.reload();
   await page.evaluate(n=>document.documentElement.style.fontSize=n+'%',font);
   const block=await page.addStyleTag({content:'#keypad button:last-child { visibility:hidden !important }'});
   await page.locator('#startButton').click();
   await page.clock.runFor(15500);
   assert.equal((await received()).length,0,'one inaccessible digit must hold Q1');
   assert.equal(await page.locator('#equationText').textContent(),'…');
   assert.equal(await page.locator('#keypad button[aria-disabled="true"]').count(),10);
   await block.evaluate(n=>n.remove());
   await page.clock.runFor(700);
   await page.waitForFunction(()=>window.fixtureReceipts?.length===1);
   const geometry=await page.evaluate(()=>{
     const equation=document.querySelector('#equationText');
     const box=equation.getBoundingClientRect();
     return {span:document.querySelector('#keypad').getBoundingClientRect().bottom-box.top,
       readable:document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===equation};
   });
   if(height===200)assert.ok(geometry.span>height,'the short viewport must actually need scrolling');
   assert.ok(geometry.readable,'the question must remain visible after probing the controls');
   const scrollAllowed=await page.evaluate(()=>{
     const e=new Event('touchmove',{bubbles:true,cancelable:true});
     Object.defineProperty(e,'touches',{value:[{}]});
     return document.querySelector('#keypad').dispatchEvent(e);
   });
   if(height===200)assert.ok(scrollAllowed,'the game must not cancel one-finger scrolling');
   const match=/^(\d+)\s*([+-])\s*(\d+)$/.exec((await page.locator('#equationText').textContent()).trim());
   assert.ok(match);
   const result=Number(match[1])+(match[2]==='+'?1:-1)*Number(match[3]);
   for(const digit of String(result))await page.locator('#keypad').getByText(digit,{exact:true}).click();
   await page.clock.runFor(800);
   assert.match(await page.locator('#questionCountText').textContent(),/2\s*\/\s*10/);
   assert.equal((await received()).length,1);
   console.log({width,height,font,geometry});
 }
} finally { await browser.close(); }
