import {test,expect} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';

test('BYOK settings validate, encrypt, unlock, change model and remove a selected provider',async()=>{
 const {context,cleanup}=await launchTestExtension({grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>{
   await chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]}});
   globalThis.fetch=async(input,init)=>{
    const url=String(input);
    if(url.endsWith('/models'))return new Response(JSON.stringify({data:[{id:'gpt-test'},{id:'gpt-next'}]}),{status:200,headers:{'Content-Type':'application/json'}});
    if(url.endsWith('/responses'))return new Response(JSON.stringify({status:'completed',output:[{content:[{type:'output_text',text:'{"ok":true}'}]}],usage:{input_tokens:4,output_tokens:2}}),{status:200,headers:{'Content-Type':'application/json'}});
    throw Error(`Unexpected provider URL ${url}`);
   };
  });
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html?panel=profile`);
  await panel.locator('#nav-settings').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('No provider configured');
  await panel.locator('#ai-storage').selectOption('encrypted');
  await panel.locator('#ai-provider').selectOption('openai');
  await panel.locator('#ai-api-key').fill('private-browser-key');
  await panel.locator('#ai-validate').click();
  await expect(panel.locator('#ai-model option')).toHaveCount(3);
  await panel.locator('#ai-model').selectOption('gpt-test');
  await panel.locator('#ai-unlock-secret').fill('browser-unlock-secret');
  await panel.locator('#ai-save').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('openai · gpt-test · unlocked');
  const vault=await worker.evaluate(async()=>(await chrome.storage.local.get('applypilotAiVault')).applypilotAiVault);
  expect(vault.provider).toBe('openai');expect(vault.model).toBe('gpt-test');expect(JSON.stringify(vault)).not.toContain('private-browser-key');
  await panel.locator('#ai-model').selectOption('gpt-next');await panel.locator('#ai-save').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('openai · gpt-next · unlocked');
  await worker.evaluate(()=>chrome.storage.session.remove('applypilotAiSession'));
  await panel.reload();await panel.locator('#nav-settings').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('locked');
  await panel.locator('#ai-unlock-secret').fill('incorrect-browser-secret');await panel.locator('#ai-unlock').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('incorrect');
  await panel.locator('#ai-unlock-secret').fill('browser-unlock-secret');await panel.locator('#ai-unlock').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('unlocked');
  panel.once('dialog',d=>d.accept());await panel.locator('#ai-remove').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('No provider configured');
  expect(await worker.evaluate(async()=>(await chrome.storage.local.get('applypilotAiVault')).applypilotAiVault)).toBeUndefined();
 }finally{await context.close();cleanup();}
});

test('website content cannot invoke the credential-bearing background AI API',async()=>{
 const site=http.createServer((_req,res)=>res.end('<h1>Application</h1>'));
 await new Promise<void>(r=>site.listen(0,'127.0.0.1',r));
 const {context,cleanup}=await launchTestExtension({grantLocalhost:true,grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const page=await context.newPage();await page.goto(`http://127.0.0.1:${(site.address() as {port:number}).port}/`);
  const tab=page.context().pages();expect(tab).toContain(page);
  const url=page.url();const chromeTab=await worker.evaluate(async u=>(await chrome.tabs.query({url:u}))[0],url);
  const injected=await worker.evaluate(async id=>chrome.scripting.executeScript({target:{tabId:id},func:()=>chrome.runtime.sendMessage({type:'applypilot:ai:status'})}),chromeTab.id!);
  expect(injected[0].result).toMatchObject({ok:false});
 }finally{await context.close();cleanup();await new Promise<void>(r=>site.close(()=>r()));}
});

test('switches explicitly from Gemini to OpenRouter and replaces the active credential',async()=>{
 const {context,cleanup}=await launchTestExtension({grantAiProviders:true});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>{
   await chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[]}});
   (globalThis as any).__providerHosts=[];
   globalThis.fetch=async(input,init)=>{
    const url=String(input);(globalThis as any).__providerHosts.push(new URL(url).host);
    if(url.includes('generativelanguage.googleapis.com')&&url.includes('/models?'))return new Response(JSON.stringify({models:[{name:'models/gemini-test',supportedGenerationMethods:['generateContent']}]}),{status:200});
    if(url.includes('generativelanguage.googleapis.com'))return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'{"ok":true}'}]}}]}),{status:200});
    if(url.endsWith('/models/user'))return new Response(JSON.stringify({data:[{id:'vendor/model',supported_parameters:['structured_outputs'],architecture:{output_modalities:['text']}}]}),{status:200});
    if(url.endsWith('/chat/completions'))return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]}),{status:200});
    throw Error('Unexpected provider URL');
   };
  });
  const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html?panel=profile`);
  await panel.locator('#nav-settings').click();
  await panel.locator('#ai-storage').selectOption('encrypted');
  await panel.locator('#ai-provider').selectOption('gemini');await panel.locator('#ai-api-key').fill('synthetic-gemini-key');await panel.locator('#ai-validate').click();
  await expect(panel.locator('#ai-model option')).toHaveCount(2);await panel.locator('#ai-model').selectOption('gemini-test');await panel.locator('#ai-unlock-secret').fill('provider-switch-secret');await panel.locator('#ai-save').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('gemini · gemini-test · unlocked');
  await panel.locator('#ai-provider').selectOption('openrouter');await panel.locator('#ai-api-key').fill('synthetic-router-key');await panel.locator('#ai-validate').click();
  await expect(panel.locator('#ai-model option')).toHaveCount(2);await panel.locator('#ai-model').selectOption('vendor/model');await panel.locator('#ai-unlock-secret').fill('provider-switch-secret');await panel.locator('#ai-save').click();
  await expect(panel.locator('#ai-connection-status')).toContainText('openrouter · vendor/model · unlocked');
  const stored=await worker.evaluate(async()=>(await chrome.storage.local.get('applypilotAiVault')).applypilotAiVault);
  expect(stored.provider).toBe('openrouter');expect(JSON.stringify(stored)).not.toContain('synthetic-gemini-key');expect(JSON.stringify(stored)).not.toContain('synthetic-router-key');
  const hosts=await worker.evaluate(()=>(globalThis as any).__providerHosts);
  expect(hosts).toContain('generativelanguage.googleapis.com');expect(hosts).toContain('openrouter.ai');
 }finally{await context.close();cleanup();}
});
