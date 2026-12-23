import {providerFor} from './provider-registry';
import {assertModelId,type ProviderId,type AiModel,type Generation,type Generated} from './types';
import {sealKey,openKey,type StoredAiConfig} from './credential-manager';
import {validationSchema} from './contract';

const storageKey='applypilotAiVault';
let unlocked:{revision:string;key:string}|undefined;
let quotaQueue=Promise.resolve();
async function stored(){const raw=(await chrome.storage.local.get(storageKey))[storageKey] as StoredAiConfig|undefined;return raw;}
export async function aiStatus(){const config=await stored();return config?{configured:true,provider:config.provider,model:config.model,revision:config.revision,unlocked:unlocked?.revision===config.revision}:{configured:false,unlocked:false};}
export async function discoverModels(provider:ProviderId,key?:string):Promise<AiModel[]>{
 const config=await stored();const credential=key||((config?.provider===provider&&unlocked?.revision===config.revision)?unlocked.key:undefined);
 if(!credential)throw Error('Enter an API key or unlock the saved configuration.');
 return providerFor(provider).listModels(credential);
}
export async function saveAiConfig(provider:ProviderId,model:string,key:string,secret:string){
 const adapter=providerFor(provider);assertModelId(model);
 if(!key||key.length>1000||/[\r\n]/.test(key))throw Error('Enter a valid API key.');
 const models=await adapter.listModels(key);
 if(!models.some(m=>m.id===model))throw Error('Choose a model available for this API key.');
 const probe=await adapter.generate(key,model,{instructions:'Return only JSON with ok true.',input:{test:'connection'},schema:validationSchema,schemaName:'applypilot_connection',maxOutputTokens:80});
 if(!probe.value||typeof probe.value!=='object'||(probe.value as {ok?:unknown}).ok!==true)throw Error('The selected model did not return the required structured output.');
 const config:StoredAiConfig={provider,model,revision:crypto.randomUUID(),encryptedKey:await sealKey(key,secret)};
 await chrome.storage.local.set({[storageKey]:config});unlocked={revision:config.revision,key};
 return aiStatus();
}
export async function changeAiModel(model:string){
 const config=await stored();if(!config||unlocked?.revision!==config.revision)throw Error('Unlock AI settings first.');
 assertModelId(model);const adapter=providerFor(config.provider);const models=await adapter.listModels(unlocked.key);
 if(!models.some(m=>m.id===model))throw Error('Choose a model available for this API key.');
 const probe=await adapter.generate(unlocked.key,model,{instructions:'Return only JSON with ok true.',input:{test:'connection'},schema:validationSchema,schemaName:'applypilot_connection',maxOutputTokens:80});
 if(!probe.value||typeof probe.value!=='object'||(probe.value as {ok?:unknown}).ok!==true)throw Error('The selected model did not return the required structured output.');
 const next={...config,model,revision:crypto.randomUUID()};await chrome.storage.local.set({[storageKey]:next});unlocked={revision:next.revision,key:unlocked.key};return aiStatus();
}
export async function unlockAi(secret:string){unlocked=undefined;const config=await stored();if(!config)throw Error('No AI provider is configured.');const key=await openKey(config.encryptedKey,secret);unlocked={revision:config.revision,key};return aiStatus();}
export async function removeAiConfig(){unlocked=undefined;await chrome.storage.local.remove(storageKey);return aiStatus();}
async function takeQuota(scope:string,cost:number){
 let allowed=false;
 const work=quotaQueue.then(async()=>{
  const now=Date.now(),minute=Math.floor(now/60000),hour=Math.floor(now/3600000);
  const all=(await chrome.storage.local.get('applypilotAiQuota')).applypilotAiQuota as Record<string,number>|undefined||{};
  const next=Object.fromEntries(Object.entries(all).filter(([k])=>{const parts=k.split(':');return parts[0]==='m'?Number(parts[1])>=minute-1:Number(parts[1])>=hour-1;}));
  const keys=[`m:${minute}`,`h:${hour}`,`s:${hour}:${scope}`],limits=[6,30,6];
  if(keys.some((k,i)=>(next[k]||0)+cost>limits[i]))return;
  keys.forEach(k=>next[k]=(next[k]||0)+cost);await chrome.storage.local.set({applypilotAiQuota:next});allowed=true;
 });
 quotaQueue=work.catch(()=>{});await work;return allowed;
}
export async function generateAi(request:Generation,scope:string,cost=1):Promise<Generated & {provider:ProviderId;model:string;revision:string}>{
 const config=await stored();const enabled=((await chrome.storage.local.get('applypilotSettings')).applypilotSettings as {aiEnabled?:boolean}|undefined)?.aiEnabled;
 if(!enabled)throw Error('AI is disabled in settings.');
 if(!config)throw Error('Configure an AI provider in Settings first.');
 if(!unlocked||unlocked.revision!==config.revision)throw Error('Unlock AI settings before requesting a suggestion.');
 if(!Number.isInteger(cost)||cost<1||cost>4||!scope||scope.length>1000)throw Error('Invalid AI request.');
 if(!await takeQuota(scope,cost))throw Error('AI request quota reached for this application.');
 const output=await providerFor(config.provider).generate(unlocked.key,config.model,request);
 return {...output,provider:config.provider,model:config.model,revision:config.revision};
}
