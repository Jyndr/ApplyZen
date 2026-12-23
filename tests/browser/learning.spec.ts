import {test,expect} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';

test('manual resume link is reviewed after verified website submission and reused across wording',async()=>{
 const server=http.createServer((req,res)=>{
  res.setHeader('content-type','text/html');
  res.end(req.url==='/two'
   ? '<h1>Designer at Other</h1><form><label>Please provide your CV link<input id="resume" type="url"></label></form>'
   : '<h1>Engineer at First</h1><form id="form"><label>Your resume URL<input id="resume" type="url"></label><button type="submit">Submit application</button></form><script>document.querySelector("#form").onsubmit=e=>{e.preventDefault();document.body.innerHTML="<main><h1>Application submitted</h1><p>Thank you for applying</p></main>"}</script>');
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{name:'Test User'},documents:[],projects:[]}}));
  const site=await context.newPage();await site.goto(base+'/one');
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('Your resume URL');
  await site.locator('#resume').fill('https://example.test/resume');
  await site.getByRole('button',{name:'Submit application'}).click();
  await expect(panel.locator('#submitted-card')).toContainText('Would you like ApplyPilot to remember', {timeout:8000});
  await panel.getByRole('button',{name:'Remember selected answers'}).click();
  const approved=await worker.evaluate(async()=>(await chrome.storage.local.get('approvedAnswers')).approvedAnswers);
  expect(Object.values(approved).some((a:any)=>a.value==='https://example.test/resume')).toBe(true);
  await site.goto(base+'/two');
  await panel.reload();
  await expect(site.locator('#resume')).toHaveValue('https://example.test/resume',{timeout:8000});
 }finally{await context.close();cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});

test('Brave keeps the cream light palette despite a saved dark preference and dark system setting',async()=>{
 const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<h1>Engineer at First</h1><form><label>Name<input></label></form>');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,brave:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({applypilotSettings:{theme:'dark',autoFillEnabled:true,developerMode:false},candidate:{version:1,onboardingStarted:true,knowledge:{name:'Test User'},documents:[],projects:[]}}));
  const site=await context.newPage();await site.goto(`http://127.0.0.1:${(server.address() as {port:number}).port}/`);
  const panel=await context.newPage();await panel.emulateMedia({colorScheme:'dark'});await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  const colors=await panel.evaluate(()=>{const root=getComputedStyle(document.documentElement);const body=getComputedStyle(document.body);return {scheme:root.colorScheme,bg:body.backgroundColor,card:root.getPropertyValue('--surface').trim(),text:root.getPropertyValue('--text').trim(),button:root.getPropertyValue('--primary').trim(),buttonText:root.getPropertyValue('--on-primary').trim(),border:root.getPropertyValue('--border').trim()};});
  expect(colors).toEqual({scheme:'light',bg:'rgb(245, 241, 232)',card:'#FCFAF5',text:'#171717',button:'#171717',buttonText:'#FCFAF5',border:'#DED9CE'});
  await expect(panel.locator('#open-profile-btn')).toBeVisible({timeout:5000});
  await panel.locator('#open-profile-btn').click();
  await expect(panel.locator('#settings-tools > summary')).toBeVisible({timeout:5000});
  await panel.locator('#settings-tools > summary').click();
  await expect(panel.locator('#setting-theme')).toHaveCount(0);
 }finally{await context.close();cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});

test('a submit click cannot verify confirmation text that was already visible',async()=>{
 const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<main><p>Application submitted</p><h1>Engineer at First</h1><form onsubmit="event.preventDefault()"><label>Resume URL<input id="resume"></label><button type="submit">Submit application</button></form></main>');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{name:'Test User'},documents:[],projects:[]}}));
  const site=await context.newPage();await site.goto(`http://127.0.0.1:${(server.address() as {port:number}).port}/`);
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await expect(panel.locator('#scan-results')).toContainText('Resume URL');
  await site.locator('#resume').fill('https://example.test/resume');
  await site.getByRole('button',{name:'Submit application'}).click();
  await expect(panel.locator('#unconfirmed-card')).toBeVisible({timeout:6000});
  await expect(panel.locator('#submitted-card')).toHaveCount(0);
 }finally{await context.close();cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});
