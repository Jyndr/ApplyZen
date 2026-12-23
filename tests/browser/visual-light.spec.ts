import {test,expect} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';

test('Brave visual review of the compact light interface',async()=>{
 const server=http.createServer((_req,res)=>{
  res.setHeader('content-type','text/html');
  res.end('<main><h1>Engineer at Example</h1><form id="apply"><label>Full name<input id="name"></label><label>Your resume URL<input id="resume" type="url"></label><button type="submit">Submit application</button></form></main><script>document.querySelector("#apply").onsubmit=e=>{e.preventDefault();document.body.innerHTML="<main><h1>Application submitted</h1><p>Thank you for applying</p></main>"}</script>');
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({brave:true,grantLocalhost:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const panel=await context.newPage();await panel.setViewportSize({width:420,height:760});await panel.emulateMedia({colorScheme:'dark'});
  const extensionUrl=`chrome-extension://${new URL(worker.url()).host}/index.html`;
  await panel.goto(extensionUrl);
  await expect(panel.locator('#upload-section')).toBeVisible();
  await panel.screenshot({path:'/tmp/applypilot-light-onboarding.png'});
  await panel.locator('#skip-resume').click();
  await expect(panel.locator('#profile-section')).toBeVisible();
  await panel.screenshot({path:'/tmp/applypilot-light-quick-profile.png',fullPage:true});

  await worker.evaluate(async()=>chrome.storage.local.set({applypilotSettings:{theme:'dark',autoFillEnabled:true,developerMode:false},candidate:{version:1,onboardingStarted:true,knowledge:{name:'Test User',firstName:'Test',lastName:'User',email:'test@example.test',location:{city:'',state:'',country:''},links:[],education:[],experience:[],skills:[],projects:[],achievements:[],preferences:{},provenance:{name:{origin:'user-provided'}},legacy:{}},documents:[],projects:[]}}));
  const site=await context.newPage();await site.goto(`http://127.0.0.1:${(server.address() as {port:number}).port}/`);
  await panel.reload();
  await expect(panel.locator('#detect-section')).toBeVisible();
  await expect(panel.locator('#scan-results')).toContainText('Your resume URL');
  await panel.screenshot({path:'/tmp/applypilot-light-application.png'});

  await panel.locator('#open-profile-btn').click();
  await expect(panel.locator('#profile-section')).toBeVisible();
  await panel.screenshot({path:'/tmp/applypilot-light-profile.png',fullPage:true});
  await panel.locator('#settings-tools > summary').click();
  await panel.screenshot({path:'/tmp/applypilot-light-settings.png',fullPage:true});
  await expect(panel.locator('#setting-theme')).toHaveCount(0);
  await panel.locator('#upload-step').evaluate((el:HTMLElement)=>el.click());
  await expect(panel.locator('#upload-section')).toBeVisible();
  await panel.screenshot({path:'/tmp/applypilot-light-resumes.png',fullPage:true});
  await panel.locator('#back-to-app-btn').click();

  await site.locator('#resume').fill('https://example.test/resume');
  await site.getByRole('button',{name:'Submit application'}).click();
  await expect(panel.locator('#submitted-card')).toContainText('Would you like ApplyPilot to remember',{timeout:8000});
  await panel.screenshot({path:'/tmp/applypilot-light-learning.png',fullPage:true});
  const colors=await panel.evaluate(()=>{const css=getComputedStyle(document.documentElement);return {scheme:css.colorScheme,bg:css.getPropertyValue('--bg').trim(),surface:css.getPropertyValue('--surface').trim(),text:css.getPropertyValue('--text').trim(),border:css.getPropertyValue('--border').trim(),primary:css.getPropertyValue('--primary').trim(),onPrimary:css.getPropertyValue('--on-primary').trim()};});
  expect(colors).toEqual({scheme:'light',bg:'#F5F1E8',surface:'#FCFAF5',text:'#171717',border:'#DED9CE',primary:'#171717',onPrimary:'#FCFAF5'});
  const rendered=await panel.evaluate(()=>{
   const style=(selector:string)=>{const c=getComputedStyle(document.querySelector(selector)!);return {background:c.backgroundColor,color:c.color,border:c.borderTopColor};};
   return {body:style('body'),card:style('#submitted-card'),input:style('#submitted-card .memory-row input[type="text"]'),primary:style('#submitted-card > button:not(.btn-ghost):not(.btn-secondary)'),secondary:style('#submitted-card .btn-secondary')};
  });
  expect(rendered.body.background).toBe('rgb(245, 241, 232)');
  expect(rendered.card.background).toBe('rgb(252, 250, 245)');
  expect(rendered.input.background).toBe('rgb(252, 250, 245)');
  expect(rendered.input.border).toBe('rgb(222, 217, 206)');
  expect(rendered.primary.background).toBe('rgb(23, 23, 23)');
  expect(rendered.primary.color).toBe('rgb(252, 250, 245)');
  expect(rendered.secondary.background).toBe('rgb(252, 250, 245)');
 }finally{await context.close();cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});
