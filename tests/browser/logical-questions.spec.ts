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

test('matrix row ownership and completion require every logical row',async()=>{
 const html=`<!doctype html><html><body><main><h1>Application</h1><form>
 <table id="single"><caption>Technical familiarity</caption><thead><tr><th>Question</th><th>Beginner</th><th>Advanced</th></tr></thead><tbody><tr><th scope="row">How familiar are you with TypeScript?</th><td><label><input type="radio" name="typescript" value="Beginner">Beginner</label></td><td><label><input type="radio" name="typescript" value="Advanced">Advanced</label></td></tr><tr><td colspan="3">Choose one level.</td></tr></tbody></table>
 <table id="matrix"><caption>Rate your experience</caption><thead><tr><th>Question</th><th>Beginner</th><th>Advanced</th></tr></thead><tbody><tr><th scope="row">Python</th><td><label><input type="radio" name="python" value="Beginner" checked>Beginner</label></td><td><label><input type="radio" name="python" value="Advanced">Advanced</label></td></tr><tr><th scope="row">SQL</th><td><label><input type="radio" name="sql" value="Beginner">Beginner</label></td><td><label><input type="radio" name="sql" value="Advanced">Advanced</label></td></tr></tbody></table>
 </form></main></body></html>`;
 const srv=await serverFor(html);const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]},applypilotSettings:{autoFillEnabled:false,developerMode:false}}));
  const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('Rate your experience');
  const extract=()=>worker.evaluate(async url=>{const tab=(await chrome.tabs.query({})).find(t=>t.url===url);return (await chrome.tabs.sendMessage(tab!.id!,{type:'applypilot:rescan'})).result as UniversalExtractionResult},srv.url);
  let result=await extract();
  expect(result.questions.some(q=>q.originalText==='How familiar are you with TypeScript?')).toBe(true);
  const matrix=result.questions.find(q=>q.questionType==='matrix'&&q.originalText==='Rate your experience');
  expect(matrix).toBeDefined();expect(matrix?.subFields?.map(s=>s.label)).toEqual(['Python','SQL']);
  expect(matrix?.answerState).toBe('empty');
  await site.locator('#matrix input[name="sql"][value="Advanced"]').check();
  result=await extract();
  expect(result.questions.find(q=>q.questionType==='matrix')?.answerState).toBe('has-value');
  await expect(panel.locator('#completed-section')).toContainText('Rate your experience');
 }finally{await context.close();cleanup();await srv.close();}
});

test('seeded unseen matrix layouts retain exact questions, row values and distinct ownership',async()=>{
 const seeds=[7,19,41,97];
 const blocks=seeds.map((seed,index)=>{
  const id=`matrix-${seed}`;
  const caption=`Rate tools in set ${seed}`;
  const levels=index%2?['Foundational','Expert']:['Beginner','Advanced'];
  const rows=index%2?['SQL','Python']:['Python','SQL'];
  const cell=(row:string,level:string,col:number)=>{
   const inputId=`${id}-${row}-${col}`;
   const input=`<input id="${inputId}" type="radio" name="${id}-${row}" value="v${seed}-${col}" ${row===rows[0]&&col===0?'checked':''}>`;
   return index%2?`<td><div class="w${seed}"><label for="${inputId}">${level}</label>${input}</div></td>`:`<td><label>${input}${level}</label></td>`;
  };
  return `<div class="outer${seed}"><table id="${id}"><caption>${caption}</caption><thead><tr><th>Question</th>${levels.map(l=>`<th>${l}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr><th scope="row">${row} ${seed}</th>${levels.map((level,col)=>cell(row,level,col)).join('')}</tr>`).join('')}</tbody></table></div>`;
 });
 const srv=await serverFor(`<!doctype html><html><body><main><h1>Application</h1><form>${blocks.join('')}</form></main></body></html>`);
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]},applypilotSettings:{autoFillEnabled:false,developerMode:false}}));
  const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('Rate tools in set 97');
  const result=await worker.evaluate(async url=>{const tab=(await chrome.tabs.query({})).find(t=>t.url===url);return (await chrome.tabs.sendMessage(tab!.id!,{type:'applypilot:rescan'})).result as UniversalExtractionResult},srv.url);
  expect(result.questions).toHaveLength(4);
  for(const [index,seed] of seeds.entries()){
   const q=result.questions.find(q=>q.originalText===`Rate tools in set ${seed}`);
   expect(q).toBeDefined();expect(q?.questionType).toBe('matrix');expect(q?.answerState).toBe('empty');
   expect(q?.subFields?.map(s=>s.label)).toEqual(index%2?[`SQL ${seed}`,`Python ${seed}`]:[`Python ${seed}`,`SQL ${seed}`]);
   expect(q?.subFields?.[0].currentValue).toBe(index%2?'Foundational':'Beginner');
  }
 }finally{await context.close();cleanup();await srv.close();}
});

test('composite date completes only after every component is answered',async()=>{
 const html='<!doctype html><html><body><main><h1>Application</h1><form><div class="date-group"><h3>Graduation date</h3><select aria-label="Month"><option value="">Choose month</option><option value="05" selected>May</option><option value="06">June</option></select><select aria-label="Year"><option value="">Choose year</option><option value="2026">2026</option><option value="2027">2027</option></select></div></form></main></body></html>';
 const srv=await serverFor(html);const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]},applypilotSettings:{autoFillEnabled:false,developerMode:false}}));
  const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('Graduation date');
  const extract=()=>worker.evaluate(async url=>{const tab=(await chrome.tabs.query({})).find(t=>t.url===url);return (await chrome.tabs.sendMessage(tab!.id!,{type:'applypilot:rescan'})).result as UniversalExtractionResult},srv.url);
  let questions=(await extract()).questions;
  expect(questions).toHaveLength(1);
  expect(questions[0]).toMatchObject({originalText:'Graduation date',questionType:'composite-date',answerState:'empty'});
  await expect(panel.locator('#completed-section')).toHaveCount(0);
  await site.getByLabel('Year').selectOption('2026');
  questions=(await extract()).questions;
  expect(questions[0]).toMatchObject({questionType:'composite-date',answerState:'has-value'});
  await expect(panel.locator('#completed-section')).toContainText('Graduation date');
 }finally{await context.close();cleanup();await srv.close();}
});

test('adjacent Other detail belongs to its choice without swallowing a follow-up question',async()=>{
 const html=`<!doctype html><html><body><main><h1>Application</h1><form>
 <div><h3>Which work mode do you prefer?</h3><div><label><input type="radio" name="work" value="Remote">Remote</label></div><div><label><input type="radio" name="work" value="Other">Other</label><input type="text" placeholder="Please specify" required></div></div>
 <div><h3>Which tools have you used?</h3><div><label><input type="checkbox" value="SQL">SQL</label></div><div><label><input type="checkbox" value="Other">Other</label><input type="text" placeholder="Other tool"></div></div>
 <div><h3>What else should we know?</h3><div><input type="text" placeholder="Your answer"></div></div>
 </form></main></body></html>`;
 const srv=await serverFor(html);const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]},applypilotSettings:{autoFillEnabled:false,developerMode:false}}));
  const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('Which work mode do you prefer?');
  const result=await worker.evaluate(async url=>{const tab=(await chrome.tabs.query({})).find(t=>t.url===url);return (await chrome.tabs.sendMessage(tab!.id!,{type:'applypilot:rescan'})).result as UniversalExtractionResult},srv.url);
  expect(result.questions.map(q=>q.originalText)).toEqual(['Which work mode do you prefer?','Which tools have you used?','What else should we know?']);
  expect(result.questions[0].subFields).toHaveLength(1);
  expect(result.questions[1].subFields).toHaveLength(1);
  expect(result.questions[2].subFields).toBeUndefined();
 }finally{await context.close();cleanup();await srv.close();}
});
