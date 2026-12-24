import {test,expect,type BrowserContext,type Worker} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';

async function mockConfiguredOpenai(context:BrowserContext,worker:Worker){
 await worker.evaluate(()=>{
  (globalThis as any).__aiRequests=[];
  globalThis.fetch=async(input,init)=>{
   const url=String(input);
   if(url.endsWith('/models'))return new Response(JSON.stringify({data:[{id:'gpt-test'}]}),{status:200,headers:{'Content-Type':'application/json'}});
   if(!url.endsWith('/responses'))throw Error(`Unexpected provider URL ${url}`);
   const body=JSON.parse(String(init?.body)),kind=body.text.format.name,payload=JSON.parse(body.input);
   (globalThis as any).__aiRequests.push({kind,payload});
   const interpretation={intent:'Describe verified work',requiredInformation:['approved evidence'],jobDependent:false,expectedFormat:'paragraph',constraints:[]};
   const answer=(r:any)=>({questionId:r.question.id,interpretation,proposedAnswer:'I built a distributed cache using Redis.',supportingEvidenceIds:[r.evidence[0].id],unsupportedClaims:[],uncertainClaims:[],clarificationRequired:false});
   const value=kind==='applypilot_connection'?{ok:true}:kind==='applypilot_resume'?{facts:[{path:'skills.0',value:'RareToolX',sourceExcerpt:'RareToolX',uncertain:false}],warnings:[]}:kind==='applypilot_batch'?{results:payload.questions.map(answer)}:answer(payload);
   return new Response(JSON.stringify({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(value)}]}],usage:{input_tokens:75,output_tokens:30}}),{status:200,headers:{'Content-Type':'application/json'}});
  };
 });
 const config=await context.newPage();await config.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
 const saved=await config.evaluate(async()=>{
  const response=await chrome.runtime.sendMessage({type:'applypilot:ai:save',provider:'openai',model:'gpt-test',key:'synthetic-key',secret:'synthetic-unlock-secret'});
  await chrome.storage.local.set({applypilotSettings:{autoFillEnabled:true,developerMode:false,aiEnabled:true,pageAiConsent:true}});
  return response;
 });
 expect(saved).toMatchObject({ok:true});await config.close();
}

test('AI suggestion waits for review, uses bounded evidence, and preserves deterministic assistance',async()=>{
 const site=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<h1>Engineer at Acme</h1><form><label>Full name<input id="name"></label><label>Describe your distributed systems project<textarea id="story"></textarea></label></form>');});
 await new Promise<void>(r=>site.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{name:'Test Person',projects:[{name:'Cache',description:'I built a distributed cache using Redis.'},{name:'Secret',description:'unreviewed secret claim'}],provenance:{'projects.0':{origin:'user-provided'},'projects.1':{origin:'resume-extracted'}}},documents:[],projects:[]}}));
  await mockConfiguredOpenai(context,worker);
  const page=await context.newPage();await page.goto(`http://127.0.0.1:${(site.address() as {port:number}).port}/`);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(page.locator('#name')).toHaveValue('Test Person',{timeout:6000});
  await expect(page.locator('#story')).toHaveValue('');
  await expect(panel.getByRole('button',{name:'Approve & fill'})).toBeVisible({timeout:6000});
  await expect(page.locator('#story')).toHaveValue('');
  const requests=await worker.evaluate(()=>(globalThis as any).__aiRequests);
  const assist=requests.find((r:any)=>r.kind==='applypilot_batch');
  expect(assist.payload.questions[0].evidence.length).toBeLessThanOrEqual(5);
  expect(JSON.stringify(assist)).toContain('distributed cache');expect(JSON.stringify(assist)).not.toContain('unreviewed secret claim');
  await panel.getByRole('button',{name:'Approve & fill'}).click();
  await expect(page.locator('#story')).toHaveValue('I built a distributed cache using Redis.',{timeout:6000});
  const metrics=await worker.evaluate(async()=>(await chrome.storage.local.get('applypilotAiMetrics')).applypilotAiMetrics);
  expect(Object.values(metrics).some((m:any)=>m.calls===1&&m.inputTokens===75&&m.provider==='openai')).toBe(true);
 }finally{await context.close();cleanup();await new Promise<void>(r=>site.close(()=>r()));}
});

test('generic profile save leaves resume-extracted claims unreviewed',async()=>{
 const {context,cleanup}=await launchTestExtension();
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{name:'Test Person',email:'test@example.com',projects:[{name:'Cache',description:'Unreviewed project'}],provenance:{'projects.0':{origin:'resume-extracted',sourceId:'doc-1'}}},documents:[],projects:[]}}));
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html?panel=profile`);
  await expect(panel.locator('#save-profile-btn')).toBeVisible();await panel.locator('#save-profile-btn').click();
  await expect.poll(async()=>worker.evaluate(async()=>(await chrome.storage.local.get('candidate')).candidate.knowledge.provenance['projects.0'].origin)).toBe('resume-extracted');
 }finally{await context.close();cleanup();}
});

test('AI resume interpretation remains unreviewed after generic profile save',async()=>{
 const {context,cleanup}=await launchTestExtension({grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await mockConfiguredOpenai(context,worker);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await panel.getByLabel('Import document').setInputFiles({name:'resume.txt',mimeType:'text/plain',buffer:Buffer.from('Alex Example\nPROJECTS\nBuilt a local cache with RareToolX')});
  await expect(panel.getByRole('button',{name:'Ask AI to interpret this resume'})).toBeVisible();
  await panel.getByRole('button',{name:'Ask AI to interpret this resume'}).click();
  await expect(panel.getByRole('status')).toContainText('unreviewed facts',{timeout:6000});
  await panel.locator('#save-profile-btn').click();await expect(panel.getByRole('status')).toContainText('Profile saved locally');
  await expect.poll(async()=>worker.evaluate(async()=>{const k=(await chrome.storage.local.get('candidate')).candidate?.knowledge;if(!k)return null;return {skill:k.skills.includes('RareToolX'),origin:k.provenance['skills.0']?.origin,excerpt:k.provenance['skills.0']?.excerpt};})).toEqual({skill:true,origin:'ai-generated',excerpt:'RareToolX'});
 }finally{await context.close();cleanup();}
});

test('two eligible questions use one automatic provider request and still require review',async()=>{
 const site=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<h1>Engineer at Acme</h1><form><label>Describe your distributed cache project<textarea id="first"></textarea></label><label>Explain your distributed cache challenges<textarea id="second"></textarea></label></form>');});
 await new Promise<void>(r=>site.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{projects:[{name:'Cache',description:'I built a distributed cache using Redis and solved recovery challenges.'}],provenance:{'projects.0':{origin:'user-provided'}}},documents:[],projects:[]}}));
  await mockConfiguredOpenai(context,worker);
  const page=await context.newPage();await page.goto(`http://127.0.0.1:${(site.address() as {port:number}).port}/`);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.getByRole('button',{name:'Approve & fill'})).toHaveCount(2,{timeout:6000});
  const requests=await worker.evaluate(()=>(globalThis as any).__aiRequests);
  expect(requests.filter((r:any)=>r.kind==='applypilot_batch')).toHaveLength(1);
  expect(requests.find((r:any)=>r.kind==='applypilot_batch').payload.questions).toHaveLength(2);
  await expect(page.locator('#first')).toHaveValue('');await expect(page.locator('#second')).toHaveValue('');
 }finally{await context.close();cleanup();await new Promise<void>(r=>site.close(()=>r()));}
});

test('same-URL steps generate once each and revisiting a step reuses its page result',async()=>{
 const html=`<h1>Engineer application</h1><form><section id="step1"><label>Describe your cache project<textarea id="first"></textarea></label><button type="button" id="next">Next</button></section><section id="step2" hidden><label>Explain your cache challenges<textarea id="second"></textarea></label><button type="button" id="back">Previous</button><button type="button" id="submit">Submit</button></section></form><script>next.onclick=()=>{step1.hidden=true;step2.hidden=false};back.onclick=()=>{step2.hidden=true;step1.hidden=false}</script>`;
 const site=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(html);});
 await new Promise<void>(r=>site.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{projects:[{name:'Cache',description:'I built a distributed cache using Redis and solved recovery challenges.'}],provenance:{'projects.0':{origin:'user-provided'}}},documents:[],projects:[]}}));
  await mockConfiguredOpenai(context,worker);
  const page=await context.newPage();await page.goto(`http://127.0.0.1:${(site.address() as {port:number}).port}/`);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect.poll(async()=>worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length)).toBe(1);
  const firstDraft=panel.locator('#ai-review-section textarea').first();
  await firstDraft.fill('I built a distributed cache using Redis. Edited by candidate.');
  await panel.reload();
  await expect(panel.locator('#ai-review-section textarea').first()).toHaveValue('I built a distributed cache using Redis. Edited by candidate.');
  await panel.locator('#rescan-btn').click();
  await expect.poll(async()=>worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length)).toBe(1);
  await page.locator('#next').click();
  await expect.poll(async()=>worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length),{timeout:6000}).toBe(2);
  await page.locator('#back').click();
  await panel.locator('#rescan-btn').click();
  await expect.poll(async()=>worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length)).toBe(2);
  await expect.poll(async()=>worker.evaluate(async()=>((await chrome.storage.local.get('applypilotApplicationSessions')).applypilotApplicationSessions?.[0]?.pages||[]).length)).toBe(2);
  const recorded=await worker.evaluate(async()=>((await chrome.storage.local.get('applypilotApplicationSessions')).applypilotApplicationSessions?.[0]?.pages||[]));
  expect(recorded.map((p:any)=>p.aiAttempts)).toEqual([1,1]);
  await panel.reload();
  await expect(panel.getByRole('button',{name:'Approve & fill'})).toBeVisible({timeout:6000});
  expect(await worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length)).toBe(2);
  await page.reload();
  await expect(panel.getByRole('button',{name:'Approve & fill'})).toBeVisible({timeout:6000});
  expect(await worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length)).toBe(2);
  await expect(page.locator('#submit')).toBeHidden();
 }finally{await context.close();cleanup();await new Promise<void>(r=>site.close(()=>r()));}
});

for(const count of [5,10])test(`${count} unresolved browser questions produce one provider generation`,async()=>{
 const questions=Array.from({length:count},(_,i)=>`<label>Describe your cache project challenge ${i+1}<textarea id="q${i}"></textarea></label>`).join('');
 const site=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(`<h1>Engineer application</h1><form>${questions}</form>`);});
 await new Promise<void>(r=>site.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{projects:[{name:'Cache',description:'I built a distributed cache using Redis and solved recovery challenges.'}],provenance:{'projects.0':{origin:'user-provided'}}},documents:[],projects:[]}}));
  await mockConfiguredOpenai(context,worker);
  const page=await context.newPage();await page.goto(`http://127.0.0.1:${(site.address() as {port:number}).port}/`);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.getByRole('button',{name:'Approve & fill'})).toHaveCount(count,{timeout:10000});
  const requests=await worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch'));
  expect(requests).toHaveLength(1);expect(requests[0].payload.questions).toHaveLength(count);
  await panel.locator('#rescan-btn').click();
  expect(await worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length)).toBe(1);
  for(let i=0;i<count;i++)await expect(page.locator(`#q${i}`)).toHaveValue('');
 }finally{await context.close();cleanup();await new Promise<void>(r=>site.close(()=>r()));}
});

test('verified contact and college fields fill without a generation request',async()=>{
 const site=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<h1>Student application</h1><form><label>Full name<input id="name"></label><label>Email<input id="email" type="email"></label><label>Mobile number<input id="mobile" type="tel"></label><label>Clg name<input id="college"></label><label>Graduation year<input id="year"></label></form>');});
 await new Promise<void>(r=>site.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{name:'Test Person',email:'test@example.test',phone:'+91 9876543210',education:[{institution:'Example Engineering College',graduationYear:'2026'}],provenance:{name:{origin:'user-provided'},email:{origin:'user-provided'},phone:{origin:'user-provided'},education:{origin:'user-reviewed'}}},documents:[],projects:[]}}));
  await mockConfiguredOpenai(context,worker);
  const page=await context.newPage();await page.goto(`http://127.0.0.1:${(site.address() as {port:number}).port}/`);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(page.locator('#name')).toHaveValue('Test Person');
  await expect(page.locator('#email')).toHaveValue('test@example.test');
  await expect(page.locator('#mobile')).toHaveValue('+91 9876543210');
  await expect(page.locator('#college')).toHaveValue('Example Engineering College');
  await expect(page.locator('#year')).toHaveValue('2026');
  await panel.locator('#rescan-btn').click();
  expect(await worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length)).toBe(0);
 }finally{await context.close();cleanup();await new Promise<void>(r=>site.close(()=>r()));}
});

test('user navigation to a different URL keeps one application session and generates for the new step',async()=>{
 const site=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(req.url==='/step2'?'<h1>Engineer application</h1><form><label>Explain your cache challenges<textarea id="second"></textarea></label><button type="button" id="submit">Submit application</button></form>':'<h1>Engineer application</h1><form><label>Describe your cache project<textarea id="first"></textarea></label><button type="button" id="next" onclick="location.href=\'/step2\'">Next</button></form>');});
 await new Promise<void>(r=>site.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{projects:[{name:'Cache',description:'I built a distributed cache using Redis and solved recovery challenges.'}],provenance:{'projects.0':{origin:'user-provided'}}},documents:[],projects:[]}}));
  await mockConfiguredOpenai(context,worker);
  const page=await context.newPage();await page.goto(`http://127.0.0.1:${(site.address() as {port:number}).port}/apply`);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect.poll(async()=>worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length)).toBe(1);
  await page.locator('#next').click();await expect(page).toHaveURL(/\/step2$/);
  await expect.poll(async()=>worker.evaluate(()=>(globalThis as any).__aiRequests.filter((r:any)=>r.kind==='applypilot_batch').length),{timeout:7000}).toBe(2);
  await expect.poll(async()=>worker.evaluate(async()=>((await chrome.storage.local.get('applypilotApplicationSessions')).applypilotApplicationSessions?.[0]?.pages||[]).length)).toBe(2);
  await expect(page.locator('#submit')).toBeVisible();
  await expect(page.locator('#second')).toHaveValue('');
 }finally{await context.close();cleanup();await new Promise<void>(r=>site.close(()=>r()));}
});
