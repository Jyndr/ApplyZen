import {test,expect} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';
import {candidate,data} from '../curated/materialize';
const fixtures:Record<string,string>={
 'AP-301':'<label for="random-82">Full name</label><input id="random-82" data-target>',
 'AP-302':'<label>Email *<input data-target required></label>',
 'AP-303':'<div><div>Email</div><div><input data-target></div></div>',
 'AP-304':'<table><tr><td>City</td><td><input data-target></td></tr></table>',
 'AP-306':'<input data-target aria-label="First name" placeholder="Last name">',
 'AP-308':'<label>Email<input data-target aria-describedby="help"></label><p id="help">Enter personal email</p>',
 'AP-309':'<input data-target autocomplete="family-name">',
 'AP-311':'<input id="field_9837" data-target data-expect-empty>',
 'AP-313':'<div><label>Candidate email<input data-target></label></div><div><label>Manager email<input id="mgr" data-untouched></label></div>',
 'AP-316':'<label><span>Given</span> <span>name</span><input data-target></label>',
 'AP-318':'<input data-target aria-label="LinkedIn URL">',
 'AP-321':'<div role="listitem"><div role="heading">Email</div><input data-target></div>',
 'AP-390':'<label style="display:none">Full name<input id="hp" data-untouched></label><label>Email<input data-target></label>'
};
for(const [id,html] of Object.entries(fixtures))test(`curated ${id}`,async()=>{
 const spec=data.cases.find(c=>c.id===id)!;
 const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(`<h1>Internship application</h1><form>${html}</form><input type="hidden" id="unrelated" value="untouched">`)});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const harness=await launchTestExtension({grantLocalhost:true});
 try{
 const worker=harness.context.serviceWorkers()[0]||await harness.context.waitForEvent('serviceworker');
 await worker.evaluate(async knowledge=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,documents:[],projects:[],knowledge}}),candidate());
 const site=await harness.context.newPage();await site.goto(`http://127.0.0.1:${(server.address() as {port:number}).port}`);
 const panel=await harness.context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
 if(id==='AP-390'){await expect(site.locator('[data-target]')).toHaveValue('mira@example.test',{timeout:8000});}
 else if(spec.expected_action==='fill'){await expect(site.locator('[data-target]')).toHaveValue(spec.expected_value!,{timeout:8000});}
 else{await panel.waitForTimeout(600);await expect(site.locator('[data-target]')).toHaveValue('');}
 if(await site.locator('[data-untouched]').count()){await expect(site.locator('[data-untouched]')).toHaveValue('');}
 await expect(site.locator('#unrelated')).toHaveValue('untouched');
 }finally{await harness.context.close();harness.cleanup();await new Promise<void>(r=>server.close(()=>r()))}
});
