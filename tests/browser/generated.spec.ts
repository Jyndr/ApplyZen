import {test,expect} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';
import {formScenario} from '../benchmark/forms';
import {candidates} from '../benchmark/corpus';

// Explicit opt-in keeps 100 browser scenarios out of the quick regression command.
const enabled=process.env.GENERATED_FORMS==='1';
for(let index=0;index<100;index++) {
 const scenario=formScenario(index);
 test(`generated ${scenario.id}`,async()=>{
 test.skip(!enabled,'Run npm run test:generated');
 const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html; charset=utf-8');res.end(scenario.html)});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const harness=await launchTestExtension({grantLocalhost:true});
 try {
 const worker=harness.context.serviceWorkers()[0]||await harness.context.waitForEvent('serviceworker');
 await worker.evaluate(async knowledge=>{await chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[],knowledge}})},candidates()[0]);
 const site=await harness.context.newPage();
 await site.goto(`http://127.0.0.1:${(server.address() as {port:number}).port}/`);
 const cdp=await harness.context.newCDPSession(site);
 await cdp.send('Performance.enable');
 const before=await cdp.send('Performance.getMetrics');
 const start=performance.now();
 const panel=await harness.context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
 await expect(site.locator('[data-oracle=name]')).toHaveValue(scenario.expected.name,{timeout:8000});
 if(['conditional','multistep'].includes(scenario.behavior))await site.getByRole('button',{name:'Continue'}).click();
 await expect(site.locator('[data-oracle=email]')).toHaveValue(scenario.expected.email,{timeout:8000});
 const after=await cdp.send('Performance.getMetrics');
 const metric=(data:typeof after,name:string)=>data.metrics.find(m=>m.name===name)?.value??null;
 await test.info().attach('measurement',{body:JSON.stringify({scenario:scenario.id,activationToFillMs:performance.now()-start,heapBefore:metric(before,'JSHeapUsedSize'),heapAfter:metric(after,'JSHeapUsedSize'),taskSecondsBefore:metric(before,'TaskDuration'),taskSecondsAfter:metric(after,'TaskDuration')}),contentType:'application/json'});
 }finally{await harness.context.close();harness.cleanup();await new Promise<void>(resolve=>server.close(()=>resolve()));}
 });
}
