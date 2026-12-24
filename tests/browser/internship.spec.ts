import {test,expect,type Worker,type Page} from '@playwright/test';
import {PDFDocument} from 'pdf-lib';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';
import type {UniversalQuestion} from '../../src/universal-schema';

function fixture(seed:number,custom:boolean,second:boolean){
 let state=seed;
 const id=()=> 'z'+(state=(Math.imul(state,1664525)+1013904223)>>>0).toString(36);
 function wrap(content:string){
  for(let i=0,n=1+state%3;i<n;i++)content=`<div class="${id()}">${content}</div>`;
  return content;
 }
 const text=(question:string,type='text')=>wrap(`<label>${question}${type==='textarea'?'<textarea required maxlength="220"></textarea>':`<input type="${type}" required id="${id()}">`}</label>`);
 const group=(title:string,opts:string[],multiple=false)=>{
  const type=multiple?'checkbox':'radio',name=id(),heading=id(),desc=id();
  const choices=opts.map(opt=>{
   const value=opt==='Other'?'__other_option__':opt;
   const choice=custom?`<div role="${type}" data-value="${value}" aria-checked="false" aria-label="${value}" tabindex="0">${opt}</div>`:
    `<label><input ${multiple?'':'required'} type="${type}" name="${name}" value="${value}">${opt}</label>`;
   return wrap(choice+(opt==='Other'?wrap('<input aria-label="Other response">'):''));
  });
  const help=multiple?`<p id="${desc}">Select exactly three options from the skills you use most.</p>`:'';
  return custom?wrap(`<section role="listitem"><div id="${heading}" role="heading">${title} *</div>${help}<div role="${multiple?'group':'radiogroup'}" aria-required="true" aria-labelledby="${heading}" ${multiple?`aria-describedby="${desc}"`:''}>${choices.join('')}</div></section>`):
    wrap(`<fieldset><legend>${title} *</legend>${help}${choices.join('')}</fieldset>`);
 };
 const first=text('Name')+text('Email ID','email')+text('Mobile Number','tel')+text('College / University')+'<button type="button" aria-label="Next">Next →</button>';
 const next=group('Expected Graduation Year',['2027','2028','Other'])+
 group('Top three skills',['SQL','Go','Python','React'],true)+text('GitHub Profile','url')+text('DSA coding profile','url')+text('LinkedIn Profile','url')+
 text('Describe an AI project and share a link','textarea')+text('Recommend a research paper on language models','textarea')+
 group('How do you rank in your cohort?',['Top 10%','Top 25%','Other'])+
 (custom?'<section role="listitem"><h3 role="heading">Upload PDF resume *</h3><button type="button">Add file</button></section>':'<label>Upload PDF resume<input type="file" required accept="application/pdf" data-max-size="1048576"></label>')+
 '<button type="button" aria-label="Back">Back</button><button type="button">Submit application</button>';
 return `<!doctype html><meta charset="utf-8"><main><h1>Engineering internship</h1><div id="jobDescription">Use Python and SQL for AI experiments.</div><form id="${id()}">${second?next:first}</form></main>
 <script>
 window.submissions=0;
 const render=(html)=>document.querySelector('form').innerHTML=html;
 document.onclick=event=>{
  const el=event.target,role=el.getAttribute('role');
  if(role==='radio'||role==='checkbox'){
   const checked=el.getAttribute('aria-checked')==='true';
   if(role==='radio')el.closest('[role="radiogroup"]').querySelectorAll('[role="radio"]').forEach(r=>r.setAttribute('aria-checked','false'));
   el.setAttribute('aria-checked', String(!checked));
  }
  if(el.getAttribute('aria-label')==='Next'){
   if(${custom}){history.pushState({},'', '/apply/next');render(${JSON.stringify(next)})}
   else location.assign('/apply/next')
  }
  if(el.getAttribute('aria-label')==='Back')history.back();
  if(el.textContent==='Submit application'){window.submissions++;document.body.innerHTML='<main><h1>Application submitted</h1><p>Thank you for applying</p></main>'}
 };
 window.onpopstate=()=>render(location.pathname.endsWith('/next')?${JSON.stringify(next)}:${JSON.stringify(first)});
 </script>`;
}

async function mock(worker:Worker){
 await worker.evaluate(()=>{
  (globalThis as any).batches=[];
  globalThis.fetch=async(input,init)=>{
   if(String(input).endsWith('/models'))return Response.json({data:[{id:'gpt-test'}]});
   const body=JSON.parse(String(init?.body)),payload=JSON.parse(body.input);
   let result:any={ok:true};
   if(body.text.format.name==='applypilot_batch'){
    (globalThis as any).batches.push(payload);
    const results=payload.questions.map(({question:q,evidence}:any)=>{
     const skill=q.text.includes('skills'),ranking=q.text.includes('cohort'),general=q.text.includes('paper');
     const ids=skill?evidence.filter((e:any)=>e.text!=='React').map((e:any)=>e.id):general||ranking?[]:evidence.filter((e:any)=>e.id.startsWith('projects.')).map((e:any)=>e.id);
     return {questionId:q.id,interpretation:{intent:'Respond',requiredInformation:ranking?['Candidate ranking']:[],jobDependent:false,expectedFormat:'text',constraints:[]},
      proposedAnswer:ranking?'':skill?'SQL, Go, Python':general?'Attention Is All You Need introduces transformer models.':'Vision AI detects labels. https://example.test/vision',
      supportingEvidenceIds:ids,unsupportedClaims:[],uncertainClaims:[],clarificationRequired:ranking};
    });
    result={results:results.reverse()};
   }
   return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}],usage:{input_tokens:90,output_tokens:50}});
  };
 });
}

async function restart(panel:Page){
 const cdp=await panel.context().newCDPSession(panel);
 let version='';
 cdp.on('ServiceWorker.workerVersionUpdated',({versions})=>{
  for(const v of versions)if(v.scriptURL.endsWith('/background.js')&&v.runningStatus==='running')version=v.versionId;
 });
 await cdp.send('ServiceWorker.enable');
 await expect.poll(()=>version).not.toBe('');
 await cdp.send('ServiceWorker.stopWorker',{versionId:version});
 await cdp.detach();
 return panel.evaluate(()=>chrome.runtime.sendMessage({type:'applypilot:ai:status'}));
}

for(const custom of [false,true])test('internship workflow '+(custom?'ARIA SPA with protected upload':'native cross-document'),async({},testInfo)=>{
 const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(fixture(custom?901:457,custom,req.url==='/apply/next'));});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const ext='chrome-extension://'+new URL(worker.url()).host+'/index.html';
  const panel=await context.newPage();await panel.setViewportSize({width:380,height:820});await panel.goto(ext+'?panel=profile');
  const pdf=await PDFDocument.create();pdf.addPage().drawText('Synthetic Candidate');const bytes=Buffer.from(await pdf.save());
  await panel.getByLabel('Import document').setInputFiles({name:'original.pdf',mimeType:'application/pdf',buffer:bytes});
  await panel.locator('#save-profile-btn').click();await expect(panel.locator('#status')).toContainText('saved locally');
  await panel.evaluate(async()=>{
   const raw=(await chrome.storage.local.get('candidate')).candidate as any;
   const knowledge={name:'Taylor Example',email:'taylor@example.test',phone:'+1 234 567 8901',education:[{institution:'Synthetic College',graduationYear:'2028'}],
    links:[{type:'GitHub',url:'https://github.com/tester'},{type:'Coding profile',url:'https://example.test/coding'},{type:'LinkedIn',url:'https://linkedin.com/in/tester'}],
    skills:['SQL','Go','Python','React'],projects:[{name:'Vision AI',description:'Vision AI detects labels.',liveDemo:'https://example.test/vision'}],
    provenance:Object.fromEntries(['name','email','phone','education.0','links.0','links.1','links.2','skills','projects.0'].map(k=>[k,{origin:'user-reviewed',sourceId:raw.documents[0].id}]))};
   await chrome.storage.local.set({candidate:{...raw,knowledge},applypilotSettings:{autoFillEnabled:true,developerMode:true,aiEnabled:true,pageAiConsent:true}});
  });
  await mock(worker);
  expect(await panel.evaluate(()=>chrome.runtime.sendMessage({type:'applypilot:ai:save',provider:'openai',key:'local-test-only',sessionOnly:true,model:'gpt-test'}))).toMatchObject({ok:true,data:{sessionOnly:true}});
  expect(await panel.evaluate(async()=>Object.hasOwn(await chrome.storage.local.get('applypilotAiVault'),'applypilotAiVault'))).toBe(false);
  const site=await context.newPage();await site.goto('http://127.0.0.1:'+(server.address() as {port:number}).port+'/apply');
  const tabId=await worker.evaluate(async url=>(await chrome.tabs.query({url}))[0].id!,site.url());
  const url=ext+'?tabId='+tabId;
  await panel.goto(url);
  const read=()=>panel.evaluate(async id=>(await chrome.tabs.sendMessage(id,{type:'applypilot:rescan'})).result.questions as UniversalQuestion[],tabId);
  await expect.poll(()=>site.locator('input').evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value))).toEqual(['Taylor Example','taylor@example.test','+1 234 567 8901','Synthetic College']);
  await expect(panel.locator('#ai-page-status')).toContainText('No eligible');
  expect(await read()).toHaveLength(4);
  expect(await worker.evaluate(()=>(globalThis as any).batches.length)).toBe(0);
  const session=()=>panel.evaluate(async()=>((await chrome.storage.session.get('applypilotSessionMeta')).applypilotSessionMeta as any).sessionId);
  const original=await session();
  expect(await restart(panel)).toMatchObject({ok:true,data:{unlocked:true,sessionOnly:true}});
  const active=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await mock(active);
  const batches=()=>active.evaluate(()=>(globalThis as any).batches);
  await site.getByRole('button',{name:'Next'}).click();
  await expect(panel.locator('#scan-results')).toContainText('cohort');
  const questions=await read();
  expect(questions.map(q=>q.originalText)).toHaveLength(9);
  expect(questions.filter(q=>q.required==='required').map(q=>q.originalText)).toHaveLength(9);
  expect(questions.filter(q=>q.questionType==='radio').map(q=>q.subFields?.length)).toEqual([1,1]);
  expect(questions.find(q=>q.questionType==='checkbox-group')).toMatchObject({originalText:'Top three skills',multiple:true,limits:{exactSelect:3}});
  expect(JSON.stringify(questions.map(q=>q.options))).not.toContain('__other_option__');
  await expect.poll(()=>site.locator('input[type=url]').evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value))).toEqual(['https://github.com/tester','https://example.test/coding','https://linkedin.com/in/tester']);
  const checked=()=>site.locator(custom?'[role=radio][aria-checked=true]':'input[type=radio]:checked').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-value')||n.getAttribute('value')));
  await expect.poll(checked).toEqual(['2028']);
  await expect(panel.locator('#ai-page-status')).toContainText('Suggestions ready',{timeout:9000});
  const [batch]=await batches();
  expect(batch.questions.map((r:any)=>r.question.text)).toHaveLength(4);
  expect(batch.questions[0].question.description).toContain('exactly three');
  expect(batch.questions[0].jobRequirements).toContain('SQL');
  expect(JSON.stringify(batch)).not.toContain('taylor@example.test');
  await expect(panel.locator('.ai-review-item')).toHaveCount(3);
  await expect(panel.locator('#scan-results')).toContainText('Candidate ranking');
  await expect(panel.locator('#scan-results')).not.toContainText('__other_option__');
  await expect(site.locator('textarea').first()).toHaveValue('');
  await panel.screenshot({path:testInfo.outputPath('review.png'),fullPage:true});
  expect(await panel.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(380);
  if(custom){
   await expect(panel.locator('#scan-results')).toContainText('protected');
   const dl=panel.waitForEvent('download');await panel.getByRole('button',{name:'Download',exact:true}).click();
   expect((await dl).suggestedFilename()).toBe('original.pdf');
  }else{
   expect(await site.locator('input[type=file]').evaluate(async(el:HTMLInputElement)=>Array.from(new Uint8Array(await el.files![0].arrayBuffer())))).toEqual([...bytes]);
  }
  await panel.locator('#rescan-btn').click();
  await site.evaluate(()=>{const p=document.createElement('p');p.textContent='Saved';document.body.append(p);});
  await panel.reload();
  await expect(panel.locator('.ai-review-item')).toHaveCount(3);
  expect(await session()).toBe(original);
  await site.getByRole('button',{name:'Back'}).click();
  await expect(site).toHaveURL(/\/apply$/);
  await expect(site.getByLabel('Email ID')).toHaveValue('taylor@example.test');
  await site.getByRole('button',{name:'Next'}).click();
  await expect(panel.locator('.ai-review-item')).toHaveCount(3);
  await expect.poll(checked).toEqual(['2028']);
  expect(await session()).toBe(original);
  const paper=panel.locator('.ai-review-item').filter({hasText:'research paper'});
  await paper.locator('input[type=checkbox]').uncheck();
  await panel.locator('.ai-review-item textarea').first().fill('Vision AI detects labels. https://example.test/vision (demo)');
  await panel.getByText('Approve selected & fill',{exact:true}).click();
  await expect(site.locator('textarea').first()).toHaveValue(/demo/);
  await expect(site.locator(custom?'[role=checkbox][aria-checked=true]':'input[type=checkbox]:checked')).toHaveCount(3);
  await expect(site.locator('textarea').last()).toHaveValue('');
  await paper.getByText('Approve & fill',{exact:true}).click();
  await expect(site.locator('textarea').last()).toHaveValue(/Attention/);
  expect(await checked()).toEqual(['2028']);
  expect(await batches()).toHaveLength(1);
  expect(await site.evaluate(()=>(window as any).submissions)).toBe(0);
  await site.getByRole('button',{name:'Submit application'}).click();
  await expect(panel.locator('#scan-results')).toContainText(/submitted/i);
  await expect.poll(()=>panel.evaluate(async()=>((await chrome.storage.local.get('applypilotHistory')).applypilotHistory as any[])?.[0]?.status)).toBe('verified');
 }finally{await context.close();cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});

test('one profile confirmation re-plans the active application and preserves edits across reload',async()=>{
 const server=http.createServer((_req,res)=>res.end('<!doctype html><form><label>Full Name<input></label><label>Email ID<input></label><label>Contact Number<input></label><label>Clg<input></label><label>Graduation Year<input></label><label>GitHub<input></label></form>'));
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>{
   const provenance=Object.fromEntries(['name','email','phone','education.0','links.0'].map(key=>[key,{origin:'resume-extracted',sourceId:'imported'}]));
   const knowledge={name:'Example Student',email:'test@example.test',phone:'5550000000',links:[{type:'GitHub',url:'https://github.com/example'}],education:[{institution:'Draft college',graduationYear:'2028'}],provenance};
   await chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge,projects:[],documents:[]}});
  });
  const site=await context.newPage();await site.goto('http://127.0.0.1:'+(server.address() as {port:number}).port+'/');
  const panel=await context.newPage();await panel.goto('chrome-extension://'+new URL(worker.url()).host+'/index.html');
  await expect(panel.locator('#ai-page-status')).toContainText('AI disabled');
  await expect(site.getByLabel('Full Name')).toHaveValue('');
  await panel.locator('#review-imports').click();
  await panel.getByLabel('Institution',{exact:true}).fill('Correct College');
  await panel.locator('#save-profile-btn').click();
  await expect(site.getByLabel('Clg')).toHaveValue('Correct College');
  await expect(site.getByLabel('Graduation Year')).toHaveValue('');
  await expect(panel.locator('.import-review')).toContainText('2028');
  await panel.getByText('Confirm displayed facts and save',{exact:true}).click();
  await expect.poll(()=>site.locator('input').evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value))).toEqual(['Example Student','test@example.test','5550000000','Correct College','2028','https://github.com/example']);
  await expect(panel.locator('#review-imports')).toBeHidden();
  expect(await worker.evaluate(async()=>((await chrome.storage.local.get('candidate')).candidate as any).knowledge.provenance.name)).toMatchObject({origin:'user-reviewed',sourceId:'imported'});
  await site.reload();
  await expect(site.getByLabel('Full Name')).toHaveValue('Example Student');
  await site.getByLabel('Email ID').fill('website@example.test');
  await panel.locator('#rescan-btn').click();await expect(panel.locator('#completed-section')).toContainText('website@example.test');
  await expect(site.getByLabel('Email ID')).toHaveValue('website@example.test');
 }finally{await context.close();cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});

test('visible AI gates, worker restart, single failed POST, explicit retry and rejection',async({},testInfo)=>{
 const server=http.createServer((_req,res)=>res.end('<!doctype html><form><label>Recommend a research paper<textarea></textarea></label><label>Describe your disability<textarea></textarea></label></form>'));
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]},applypilotSettings:{aiEnabled:true,developerMode:true}}));
  const site=await context.newPage();await site.goto('http://127.0.0.1:'+(server.address() as {port:number}).port+'/');
  const panel=await context.newPage();await panel.setViewportSize({width:360,height:800});await panel.goto('chrome-extension://'+new URL(worker.url()).host+'/index.html');
  const status=panel.locator('#ai-page-status');
  await expect(status).toContainText('Provider not configured');
  await mock(worker);
  await panel.evaluate(()=>chrome.runtime.sendMessage({type:'applypilot:ai:save',provider:'openai',key:'test-placeholder',model:'gpt-test',secret:'test-only-secret'}));
  await expect(status).toContainText('Consent required');
  expect(await restart(panel)).toMatchObject({ok:true,data:{unlocked:true,hasVault:true}});
  const active=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await active.evaluate(()=>chrome.storage.session.remove('applypilotAiSession'));
  await expect(status).toContainText('Credentials locked');
  await panel.locator('#nav-settings').click();
  await panel.reload();await panel.locator('#nav-settings').click();
  await expect(panel.locator('#ai-unlock')).toBeVisible();
  await panel.screenshot({path:testInfo.outputPath('settings.png'),fullPage:true});
  await panel.locator('#ai-unlock').click();await expect(panel.locator('#ai-connection-status')).toContainText('at least 12');
  await mock(active);
  await panel.locator('#ai-unlock-secret').fill('test-only-secret');await panel.locator('#ai-unlock').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('unlocked');
  await expect(status).toContainText('Consent required');
  await active.evaluate(()=>{
    const success=globalThis.fetch;
    globalThis.fetch=async(input,init)=>{
     if(!String(input).endsWith('/responses'))return success(input,init);
     (globalThis as any).posts=((globalThis as any).posts||0)+1;
     return (globalThis as any).posts===1?new Response('private error',{status:500}):success(input,init);
    };
  });
  await panel.locator('#setting-page-ai').check();await panel.locator('#nav-assistant').click();
  await expect(status).toContainText('Provider request failed');
  await expect(panel.locator('#scan-results')).not.toContainText('private error');
  await panel.locator('#rescan-btn').click();await panel.waitForTimeout(850);
  expect(await active.evaluate(()=>(globalThis as any).posts)).toBe(1);
  await panel.getByText('Retry AI for this page',{exact:true}).click();
  await expect(status).toContainText('Suggestions ready');
  expect(await active.evaluate(()=>(globalThis as any).posts)).toBe(2);
  expect(await active.evaluate(()=>(globalThis as any).batches[0].questions.length)).toBe(1);
  await expect(panel.locator('#diagnostics-panel')).toContainText('Sensitive or personal factual question');
  await panel.getByText('Reject',{exact:true}).click();
  await expect(panel.locator('.ai-review-item')).toHaveCount(0);
  await expect(site.locator('textarea').first()).toHaveValue('');
  const restricted=await active.evaluate(async url=>{
    const tab=(await chrome.tabs.query({url}))[0];
    return (await chrome.scripting.executeScript({target:{tabId:tab.id!},func:async()=>{
     try{return !(await chrome.storage.session.get('applypilotAiSession')).applypilotAiSession;}catch{return true;}
    }}))[0].result;
  },site.url());
  expect(restricted).toBe(true);
 }finally{await context.close();cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});
