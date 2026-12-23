import {test,expect} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';
import {data} from '../curated/materialize';

async function fixture(html:string){
 const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(html)});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 return {url:`http://127.0.0.1:${(server.address() as {port:number}).port}/`,close:()=>new Promise<void>(r=>server.close(()=>r()))};
}
async function seed(worker:any){
 await worker.evaluate(async()=>{
  const req=indexedDB.open('applypilot-files',1);
  await new Promise<void>((resolve,reject)=>{req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('resumes'))req.result.createObjectStore('resumes')};req.onerror=()=>reject(req.error);req.onsuccess=()=>{const tx=req.result.transaction('resumes','readwrite');tx.objectStore('resumes').put(new File(['PDFRESUME'],'Mira_Backend.pdf',{type:'application/pdf'}),'doc-1');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)};});
  await chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[{id:'doc-1',name:'Mira_Backend.pdf',type:'application/pdf',size:9,hash:'h',text:'Resume',links:[],warnings:[],extractedAt:new Date().toISOString()}],projects:[],knowledge:{name:'Mira Example',email:'mira@example.test',phone:'',location:{city:'',state:'',country:''},links:[],skills:[],education:[],experience:[],projects:[],achievements:[],preferences:{},provenance:{name:{origin:'user-provided'}},legacy:{}}}});
 });
}

test('AP-391/AP-441 native and wrapped uploads attach a permitted original',async()=>{
 const srv=await fixture('<h1>Engineer application</h1><form><div role="listitem"><div role="heading">Resume *</div><div class="w-file-upload"><input id="resume" type="file" accept="application/pdf" required style="opacity:0;width:1px;height:30px"><label for="resume">Upload File</label></div></div></form>');
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await seed(worker);const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect.poll(()=>site.locator('#resume').evaluate((el:HTMLInputElement)=>el.files?.[0]?.name||''),{timeout:8000}).toBe('Mira_Backend.pdf');
  const original=await site.locator('#resume').evaluate((el:HTMLInputElement)=>el.files?.[0]?.name);
  await panel.locator('#rescan-btn').click();await expect.poll(()=>site.locator('#resume').evaluate((el:HTMLInputElement)=>el.files?.[0]?.name)).toBe(original);
 }finally{await context.close();cleanup();await srv.close();}
});

test('AP-447 an existing attachment is preserved',async()=>{
 const srv=await fixture('<h1>Engineer application</h1><form><label>Resume *<input id="resume" type="file" accept="application/pdf" required></label></form>');
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await seed(worker);const site=await context.newPage();await site.goto(srv.url);
  await site.locator('#resume').setInputFiles({name:'Existing.pdf',mimeType:'application/pdf',buffer:Buffer.from('EXISTING')});
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('done');
  expect(await site.locator('#resume').evaluate((el:HTMLInputElement)=>el.files?.[0]?.name)).toBe('Existing.pdf');
 }finally{await context.close();cleanup();await srv.close();}
});

test('file type and size restrictions leave an incompatible original unattached',async()=>{
 const srv=await fixture('<h1>Engineer application</h1><form><div role="listitem"><div role="heading">Profile image *</div><input id="type" type="file" accept="image/png" required></div><div role="listitem"><div role="heading">Resume *</div><input id="size" type="file" accept="application/pdf" data-max-size="2" required></div></form>');
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await seed(worker);const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('left');
  expect(await site.locator('#type').evaluate((el:HTMLInputElement)=>el.files?.length||0)).toBe(0);
  expect(await site.locator('#size').evaluate((el:HTMLInputElement)=>el.files?.length||0)).toBe(0);
 }finally{await context.close();cleanup();await srv.close();}
});

test('AP-442 Google Forms-style protected Add file remains required and exact date question is preserved',async()=>{
 const srv=await fixture('<h1>Engineer application</h1><form><div role="listitem"><div role="heading" id="join">What is your expected date of joining?</div><input id="date" type="date" aria-label="Availability"></div><div role="listitem"><div role="heading">Resume (PDF via Drive) *</div><div role="button" id="add">Add file</div><span class="vnumgf">Required</span></div><button type="submit">Submit application</button></form>');
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await seed(worker);const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('What is your expected date of joining?');
  await site.locator('#date').fill('2027-01-01');
  await expect(panel.locator('#scan-results')).toContainText('1 left');
  await expect(panel.locator('#scan-results')).toContainText('Required · Upload using the page file dialog');
  await expect(panel.getByRole('button',{name:'Attach resume'})).toBeVisible();
  await expect(panel.getByRole('button',{name:'Download'})).toBeVisible();
 }finally{await context.close();cleanup();await srv.close();}
});

test('AP-443/AP-444 upload rejection and validation failure cannot open learning review',async()=>{
 const srv=await fixture('<h1>Engineer application</h1><form id="form"><div role="listitem"><div role="heading">Resume *</div><input id="resume" type="file" accept="application/pdf" required><div id="error" role="alert" hidden>Upload failed</div></div><label>Why this role?<textarea id="why" required></textarea></label><button type="submit">Submit application</button></form><script>document.querySelector("#resume").onchange=e=>{setTimeout(()=>{e.target.value="";document.querySelector("#error").hidden=false},50)};document.querySelector("#form").onsubmit=e=>{e.preventDefault();document.body.insertAdjacentHTML("beforeend","<p role=alert>Please upload a resume</p>")}</script>');
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await seed(worker);const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(site.locator('#resume')).toHaveJSProperty('value','',{timeout:5000});
  await site.locator('#why').fill('I enjoy engineering.');await site.getByRole('button',{name:'Submit application'}).click();
  await expect(panel.locator('#submitted-card')).toHaveCount(0);
  await expect(panel.locator('#scan-results')).toContainText('left');
 }finally{await context.close();cleanup();await srv.close();}
});

test('accessible upload dialog accepts the saved original after explicit Attach action',async()=>{
 const srv=await fixture('<h1>Engineer application</h1><form><div role="listitem"><div role="heading">Resume *</div><button type="button" id="add">Add file</button><span class="vnumgf">Required</span></div></form><script>document.querySelector("#add").onclick=()=>{const d=document.createElement("div");d.setAttribute("role","dialog");d.innerHTML="<input id=picker type=file accept=application/pdf>";document.body.append(d);d.querySelector("input").onchange=e=>{const receipt=document.createElement("span");receipt.className="uploaded-file";receipt.textContent=e.target.files[0].name;document.querySelector("[role=listitem]").append(receipt)}};</script>');
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await seed(worker);const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await panel.getByRole('button',{name:'Attach resume'}).click();
  await expect.poll(()=>site.locator('#picker').evaluate((el:HTMLInputElement)=>el.files?.[0]?.name||''),{timeout:5000}).toBe('Mira_Backend.pdf');
  await expect(site.locator('.uploaded-file')).toHaveText('Mira_Backend.pdf');
 }finally{await context.close();cleanup();await srv.close();}
});

test('permitted dropzone receives the saved original and shows a page receipt',async()=>{
 const srv=await fixture('<h1>Engineer application</h1><form><div role="listitem"><div role="heading">Resume *</div><div class="dropzone" data-accept="application/pdf" ondrop="event.preventDefault();const f=event.dataTransfer.files[0];this.insertAdjacentHTML(\'beforeend\',\'<span class=uploaded-file>\'+f.name+\'</span>\')"><button type="button">Add file</button></div><span class="vnumgf">Required</span></div></form>');
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await seed(worker);const site=await context.newPage();await site.goto(srv.url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await panel.getByRole('button',{name:'Attach resume'}).click();
  await expect(site.locator('.uploaded-file')).toHaveText('Mira_Backend.pdf');
 }finally{await context.close();cleanup();await srv.close();}
});

test('direct website submission across a same-origin page transition retains learning until verified confirmation',async()=>{
 const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(req.url==='/thanks'?'<main><h1>Application submitted</h1><p>Thank you for applying</p></main>':'<h1>Engineer application</h1><form><label>Portfolio URL<input id="answer" type="url"></label><button type="button" id="submit">Submit application</button></form><script>document.querySelector("#submit").onclick=()=>location.href="/thanks"</script>');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await seed(worker);const site=await context.newPage();await site.goto(`http://127.0.0.1:${(server.address() as {port:number}).port}/apply`);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await site.locator('#answer').fill('https://mira.example.test');await site.locator('#submit').click();
  await expect(panel.locator('#submitted-card')).toContainText('Would you like ApplyPilot to remember',{timeout:8000});
 }finally{await context.close();cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});

test('curated file and submission cases remain mapped to independent browser oracles',()=>{
 for(const id of ['AP-391','AP-441','AP-442','AP-443','AP-444','AP-447'])expect(data.cases.some(c=>c.id===id)).toBe(true);
});
