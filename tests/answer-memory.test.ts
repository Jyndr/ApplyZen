import {it,expect,vi} from 'vitest';
import {emptyState} from '../src/model';
import {createMemory,findAnswers,staleReason,prepareAssistance} from '../src/answer-memory';
import {remember,approvedAnswers} from '../src/answers';
const app={identity:'application-A',session:'session-A',company:'Acme',role:'Engineer'};
const state=emptyState();state.knowledge!.projects=[{name:'Storage',description:'replication fault tolerance'}];
function answer(scope:Parameters<typeof createMemory>[3]='technical',question='Describe distributed systems experience'){
 return {question,value:'I tested replication.',scope:'legacy-key',savedAt:new Date().toISOString(),memory:createMemory(question,state,app,scope)};
}
it('reuses approved technical answers across applications without loose similarity',()=>{
 const a=answer();expect(findAnswers(a.question,{...app,identity:'B'},{a},state)).toHaveLength(1);
 expect(findAnswers('Describe experience with GitHub',app,{a},state)).toHaveLength(0);
});
it('enforces company, role and application context and rejects unsafe scopes',()=>{
 for(const scope of ['company','role','application'] as const){const a=answer(scope);const other={identity:'B',session:'B',company:'Other',role:'Designer'};expect(findAnswers(a.question,other,{a},state)).toHaveLength(0);}
 expect(()=>answer('technical','Why this company?')).toThrow();
 expect(()=>answer('global-factual','Why this role?')).toThrow();
 expect(()=>createMemory('Describe project',state,app,'project')).toThrow();
});
it('blocks changed, deleted, unreviewed and expired sources until explicit reapproval',()=>{
 const a=answer();for(const change of ['edit','delete','unreviewed']){const s=structuredClone(state);if(change==='edit')s.knowledge!.projects[0].description='Changed';if(change==='delete')s.knowledge!.projects=[];if(change==='unreviewed')s.knowledge!.provenance['projects.0']={origin:'resume-extracted'};expect(staleReason(a,s)).toBeTruthy();}
 a.memory.expiresAt='2000-01-01';expect(staleReason(a,state)).toContain('date');
 expect(()=>createMemory('When can you start?',state,app,'preference')).toThrow();
});
it('persists metadata alongside existing answers without losing candidate data',async()=>{
 const db:Record<string,unknown>={candidate:structuredClone(state),approvedAnswers:{legacy:{question:'Old',value:'Preserved',scope:'old',savedAt:'2020'}}};
 vi.stubGlobal('chrome',{storage:{local:{get:async(key:string)=>({[key]:db[key]}),set:async(value:object)=>Object.assign(db,value)}}});
 const field={key:'q',label:'Describe distributed systems experience',canonical:'openQuestion',status:'recognized',type:'textarea'} as any;
 await remember(field,'I tested replication.','https://example.test/apply',false,{app,scope:'technical'});
 const answers=await approvedAnswers();expect(answers.legacy.value).toBe('Preserved');expect(findAnswers(field.label,{...app,identity:'B'},answers,state)[0].stale).toBeUndefined();
 expect(db.candidate).toEqual(state);vi.unstubAllGlobals();
});

it('prepares only current approved answers for the future AI boundary',()=>{
 const a=answer();const result=prepareAssistance(a.question,state,app,{a},{wordLimit:100});
 expect(result.approvedAnswers).toHaveLength(1);expect(result.wordLimit).toBe(100);expect(result.externalRequestsAllowed).toBe(false);
 const next=structuredClone(state);next.knowledge!.projects=[];
 expect(prepareAssistance(a.question,next,app,{a}).approvedAnswers).toHaveLength(0);
});
it('supports narrow factual paraphrases and explicit project context without semantic guessing',()=>{
 const q='What is your GitHub URL?';const a={...answer('global-factual',q)};
 expect(findAnswers('Please provide your GitHub link',app,{a},state)).toHaveLength(1);
 expect(findAnswers('Describe your experience with GitHub',app,{a},state)).toHaveLength(0);
 const project={...answer(),question:'Describe the Store project',memory:createMemory('Describe the Store project',state,app,'project','Store')};
 expect(findAnswers(project.question,{...app,identity:'other'},{project},state)).toHaveLength(1);
 expect(findAnswers('Describe the Other project',app,{project},state)).toHaveLength(0);
});
