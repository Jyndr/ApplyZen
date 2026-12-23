import {test,expect} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';
import type {UniversalExtractionResult} from '../../src/universal-schema';

function fixture(seed:number){
 let state=seed;
 const token=()=>{state=(state*1664525+1013904223)>>>0;return `x${state.toString(36)}`};
 const card=(inside:string)=>{let wrapped=inside;for(let depth=0;depth<1+seed%3;depth++)wrapped=`<div class="${token()}">${wrapped}</div>`;return wrapped};
 const groupName=token();
 const option=(kind:'radio'|'checkbox',value:string,checked=false)=>{
  const id=token();
  const input=`<input id="${id}" type="${kind}" ${kind==='radio'?`name="${groupName}"`:''} value="${value}" ${checked?'checked':''}>`;
  return seed%2?`<label for="${id}">${value}</label>${input}`:`<label>${input}${value}</label>`;
 };
 const joinId=token();const joinHeadingId=token();
 const joinHeading=seed%4===0?`<label for="${joinId}">What is your expected joining date?</label>`:seed%4===1?`<div id="${joinHeadingId}" role="heading">What is your expected joining date?</div>`:`<h3 id="${joinHeadingId}">What is your expected joining date?</h3>`;
 const joinInput=`<input id="${joinId}" type="text" placeholder="Your answer" ${seed%4===1?`aria-labelledby="${joinHeadingId}"`:'aria-label="Your answer"'} required>`;
 const groups=[
  card(`<h3>Preferred work arrangement?</h3><div>${option('radio','Remote',true)}${option('radio','Onsite')}<label><input type="radio" name="${groupName}" value="Other">Other<input type="text" placeholder="Other response" required></label></div>`),
  card(`<h3>Do you require sponsorship?</h3><div>${option('radio','Yes')}${option('radio','No')}</div>`),
  card(`<div role="heading">Which tools have you used?</div><div>${option('checkbox','SQL',true)}${option('checkbox','Python')}<label><input type="checkbox" value="Other">Other<input type="text" placeholder="Other response"></label></div>`),
  card(`${joinHeading}<div>${joinInput}</div><small>Enter a future date.</small>`),
  card(`<h3>Graduation date</h3><div><select aria-label="Month"><option value="">Select an option</option><option>01</option><option>02</option><option>03</option></select><select aria-label="Year"><option value="">Select an option</option><option>2025</option><option>2026</option><option>2027</option></select></div>`)
 ];
 const order=seed%2?[...groups].reverse():groups;
 return `<!doctype html><html><body><main><h1>Application</h1><form>${order.join('')}</form></main></body></html>`;
}

async function serverFor(html:string){
 const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(html)});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 return {url:`http://127.0.0.1:${(server.address() as {port:number}).port}/`,close:()=>new Promise<void>(r=>server.close(()=>r()))};
}

for(const seed of [11,29,73,101])test(`randomized logical question boundaries ${seed}`,async()=>{
 const srv=await serverFor(fixture(seed));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]},applypilotSettings:{autoFillEnabled:false,developerMode:false}}));
  const site=await context.newPage();await site.goto(srv.url);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('Preferred work arrangement?');
  const result=await worker.evaluate(async url=>{const tab=(await chrome.tabs.query({})).find(t=>t.url===url);return (await chrome.tabs.sendMessage(tab!.id!,{type:'applypilot:rescan'})).result as UniversalExtractionResult},srv.url);
  const questions=result.questions;
  expect(questions).toHaveLength(5);
  const byText=(text:string)=>questions.find(q=>q.originalText===text);
  expect(byText('Preferred work arrangement?')).toMatchObject({questionType:'radio',options:['Remote','Onsite','Other'],currentValue:'Remote',answerState:'has-value'});
  expect(byText('Preferred work arrangement?')?.subFields).toHaveLength(1);
  expect(byText('Do you require sponsorship?')).toMatchObject({questionType:'radio',options:['Yes','No'],answerState:'empty'});
  expect(byText('Which tools have you used?')).toMatchObject({questionType:'checkbox-group',options:['SQL','Python','Other'],currentValue:'SQL'});
  expect(byText('Which tools have you used?')?.subFields).toHaveLength(1);
  expect(byText('What is your expected joining date?')).toMatchObject({required:'required',answerState:'empty'});
  expect(byText('Graduation date')).toMatchObject({questionType:'composite-date'});
  expect(questions.some(q=>['Your answer','Other response','Remote','Onsite','SQL','Python'].includes(q.originalText))).toBe(false);
  expect(await panel.locator('#scan-results').innerText()).toContain('left');
 }finally{await context.close();cleanup();await srv.close();}
});

test('conditional auxiliary control stays with its choice while an independent follow-up remains separate',async()=>{
 const html='<!doctype html><html><body><main><h1>Application</h1><form><div class="a82"><h3>Which schedule can you work?</h3><div><label><input type="radio" name="schedule" value="Morning">Morning</label><label><input type="radio" name="schedule" value="Other" aria-controls="detail">Other</label></div><div id="detail"><input type="text" placeholder="Other response" required></div><h4>What is your backup schedule?</h4><div><input type="text" placeholder="Your answer"></div></div><div id="slot"></div></form></main></body></html>';
 const srv=await serverFor(html);const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]},applypilotSettings:{autoFillEnabled:false,developerMode:false}}));
  const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('Which schedule can you work?');
  const extract=()=>worker.evaluate(async url=>{const tab=(await chrome.tabs.query({})).find(t=>t.url===url);return (await chrome.tabs.sendMessage(tab!.id!,{type:'applypilot:rescan'})).result as UniversalExtractionResult},srv.url);
  let questions=(await extract()).questions;
  expect(questions.map(q=>q.originalText)).toEqual(['Which schedule can you work?','What is your backup schedule?']);
  expect(questions[0].subFields).toHaveLength(1);
  await site.locator('input[value="Other"]').check();
  questions=(await extract()).questions;
  expect(questions[0].answerState).toBe('empty');
  await site.locator('#detail input').fill('Evenings');
  questions=(await extract()).questions;
  expect(questions[0].answerState).toBe('has-value');
  await site.locator('#slot').evaluate(el=>{el.innerHTML='<div><h3>How soon can you begin?</h3><div><input type="text" placeholder="Your answer" required></div></div>'});
  await expect(panel.locator('#scan-results')).toContainText('How soon can you begin?');
  questions=(await extract()).questions;
  expect(questions).toHaveLength(3);
  expect(questions[2]).toMatchObject({originalText:'How soon can you begin?',required:'required',answerState:'empty'});
 }finally{await context.close();cleanup();await srv.close();}
});
