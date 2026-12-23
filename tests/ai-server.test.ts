import {it,expect} from 'vitest';
// @ts-expect-error The small Node backend is deliberately plain ESM.
import {validateAssistRequest,validateAssistBatchRequest,validateAssistOutput,validateAssistBatchOutput,validateResumeRequest,validateResumeOutput,createQuotaLimiter} from '../server/ai-policy.mjs';
const raw={applicationIdentity:'app-A',applicationSession:'session-A',question:{id:'q1',text:'Describe your cache project',options:[],limits:{wordLimit:30}},evidence:[{id:'projects.0',text:'I built a Redis cache in 2024.'}],previousAnswers:[]};
const answer={questionId:'q1',interpretation:{intent:'Describe project',requiredInformation:['project'],jobDependent:false,expectedFormat:'paragraph',constraints:[]},proposedAnswer:'I built a Redis cache in 2024.',supportingEvidenceIds:['projects.0'],unsupportedClaims:[],uncertainClaims:[],clarificationRequired:false};
it('rejects malformed, sensitive and oversized requests before provider use',()=>{
 expect(validateAssistRequest(raw)).toMatchObject({applicationIdentity:'app-A'});
 expect(()=>validateAssistRequest({...raw,question:{...raw.question,text:'Enter your password'}})).toThrow(/Sensitive/);
 expect(()=>validateAssistRequest({...raw,evidence:[raw.evidence[0],raw.evidence[0]]})).toThrow(/Duplicate/);
 expect(()=>validateAssistRequest({...raw,extra:'untrusted'})).toThrow();
 expect(()=>validateAssistRequest({...raw,jobRequirements:'x'.repeat(1501)})).toThrow();
});
it('requires supported model answers, valid options and coherent clarification',()=>{
 const request=validateAssistRequest(raw);expect(validateAssistOutput(answer,request).proposedAnswer).toContain('2024');
 expect(()=>validateAssistOutput({...answer,questionId:'q2'},request)).toThrow(/Question/);
 expect(()=>validateAssistOutput({...answer,supportingEvidenceIds:['missing']},request)).toThrow(/Unknown/);
 expect(()=>validateAssistOutput({...answer,proposedAnswer:'I built 50 caches.'},request)).toThrow(/Unsupported number/);
 expect(()=>validateAssistOutput({...answer,uncertainClaims:['leadership']},request)).toThrow(/Unverified/);
 expect(()=>validateAssistOutput({...answer,proposedAnswer:''},request)).toThrow(/clarification/);
 const options=validateAssistRequest({...raw,question:{...raw.question,options:['Redis','Postgres'],limits:{exactSelect:1}}});
 expect(()=>validateAssistOutput({...answer,proposedAnswer:'Postgres'},options)).toThrow(/lacks evidence/);
 expect(validateAssistOutput({...answer,proposedAnswer:'Redis'},options).proposedAnswer).toBe('Redis');
 expect(()=>validateAssistOutput({...answer,proposedAnswer:'I led a large team of architects.'},request)).toThrow(/textual support/);
 const repository=validateAssistRequest({...raw,evidence:[{id:'projects.0',text:'The repository contains a Redis cache built in 2024.'}]});
 expect(()=>validateAssistOutput(answer,repository)).toThrow(/Personal authorship/);
});
it('requires resume facts to cite an exact source excerpt and use a supported path',()=>{
 const request=validateResumeRequest({sourceId:'doc-1',text:'Alex Example\nRedis cache'});
 expect(validateResumeOutput({facts:[{path:'projects.0.name',value:'Cache',sourceExcerpt:'Redis cache',uncertain:true}],warnings:[]},request).facts).toHaveLength(1);
 expect(()=>validateResumeOutput({facts:[{path:'projects.0.personalContributions',value:'I built it',sourceExcerpt:'Redis cache',uncertain:false}],warnings:[]},request)).toThrow(/Unsupported/);
 expect(()=>validateResumeOutput({facts:[{path:'name',value:'Alex',sourceExcerpt:'Other person',uncertain:false}],warnings:[]},request)).toThrow(/Unsupported/);
 expect(()=>validateResumeOutput({facts:[{path:'skills.0',value:'Python',sourceExcerpt:'Redis',uncertain:false}],warnings:[]},request)).toThrow(/Unsupported resume value/);
});
it('enforces minute, hourly and per-application quotas without charging rejected requests',()=>{
 const take=createQuotaLimiter({perMinute:2,perHour:4,perScopeHour:2});
 const now=Date.UTC(2026,11,23,0,0,0);
 expect(take('app-A',now)).toBe(true);expect(take('app-A',now)).toBe(true);
 expect(take('app-A',now)).toBe(false);
 expect(take('app-B',now+60000)).toBe(true);expect(take('app-C',now+60000)).toBe(true);
 expect(take('app-D',now+120000)).toBe(false);
 expect(take('app-A',now+3600000)).toBe(true);
 expect(take('app-A',now+3600000,3)).toBe(false);
});
it('validates every batched question and rejects duplicate or cross-context outputs',()=>{
 const second={...raw,question:{...raw.question,id:'q2',text:'Describe your Redis project'}};
 const batch=validateAssistBatchRequest({applicationIdentity:'app-A',applicationSession:'session-A',requests:[raw,second]});
 expect(validateAssistBatchOutput({results:[answer,{...answer,questionId:'q2'}]},batch).results).toHaveLength(2);
 expect(()=>validateAssistBatchRequest({applicationIdentity:'app-A',applicationSession:'session-A',requests:[raw,{...second,applicationIdentity:'app-B'}]})).toThrow(/context/);
 expect(()=>validateAssistBatchOutput({results:[answer,answer]},batch)).toThrow(/duplicate/);
});
