import {test,expect} from '@playwright/test';
import http from 'node:http';
import {launchTestExtension} from './ext-helper';

test('repeated activation disconnects observers and leaves unrelated tabs dormant',async()=>{
 const server=http.createServer((_req,res)=>res.end('<h1>Apply</h1><label>Email<input type="email"></label>'));
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const harness=await launchTestExtension({grantLocalhost:true});
 try {
 const worker=harness.context.serviceWorkers()[0]||await harness.context.waitForEvent('serviceworker');
 const url=`http://127.0.0.1:${(server.address() as {port:number}).port}/`;
 const site=await harness.context.newPage();await site.goto(url+'active');
 const inactive=await harness.context.newPage();await inactive.goto(url+'inactive');
 const results=await worker.evaluate(async url=>{
  const tabs=await chrome.tabs.query({});const target=tabs.find(t=>t.url===url+'active')!;
  await chrome.scripting.executeScript({target:{tabId:target.id!},func:()=>{
   const state={active:0,callbacks:0};(globalThis as any).__observerProbe=state;
   const Native=MutationObserver;
   globalThis.MutationObserver=class extends Native {
    private running=false;
    constructor(callback:MutationCallback){super((...args)=>{state.callbacks++;callback(...args)})}
    observe(target:Node,options?:MutationObserverInit){super.observe(target,options);if(!this.running){this.running=true;state.active++}}
    disconnect(){super.disconnect();if(this.running){state.active--;this.running=false}}
   };
  }});
  await chrome.scripting.executeScript({target:{tabId:target.id!},files:['content.js']});
  const cycles=[];
  for(let i=0;i<20;i++){
   const start=await chrome.tabs.sendMessage(target.id!,{type:'applypilot:start-scan',sessionId:`cycle-${i}`});
   const active=await chrome.scripting.executeScript({target:{tabId:target.id!},func:()=>({...((globalThis as any).__observerProbe)})});
   await chrome.tabs.sendMessage(target.id!,{type:'applypilot:stop-scan'});
   const stopped=await chrome.scripting.executeScript({target:{tabId:target.id!},func:()=>({...((globalThis as any).__observerProbe)})});
   cycles.push({ok:start.ok,active:active[0].result.active,stopped:stopped[0].result.active});
  }
  const other=tabs.find(t=>t.url===url+'inactive')!;
  const dormant=await chrome.scripting.executeScript({target:{tabId:other.id!},func:()=>Boolean((globalThis as any).__applypilotUniversalInstalled)});
  return {cycles,dormant:dormant[0].result};
 },url);
 expect(results.dormant).toBe(false);
 expect(results.cycles).toHaveLength(20);
 for(const cycle of results.cycles){expect(cycle.ok).toBe(true);expect(cycle.active).toBe(1);expect(cycle.stopped).toBe(0)}
 }finally{await harness.context.close();harness.cleanup();await new Promise<void>(r=>server.close(()=>r()));}
});
