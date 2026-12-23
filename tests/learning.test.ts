import {expect,it,vi} from 'vitest';
import {LearningSession} from '../src/learning';
import {findAnswers} from '../src/answer-memory';
import {approvedAnswers,remember} from '../src/answers';
import {emptyState} from '../src/model';
import type {UniversalQuestion} from '../src/universal-schema';

const app={identity:'https://jobs.test/one',session:'one',company:'A',role:'Engineer'};
const q=(question:string,value='',type:UniversalQuestion['questionType']='url')=>({controlKey:question,originalText:question,normalizedText:question,questionType:type,options:[],currentValue:value,canonical:'openQuestion'} as UniversalQuestion);
it('keeps observations transient across steps, retaining the last meaningful answer',()=>{
 const session=new LearningSession();session.observe([q('Resume URL')],app);
 session.observe([q('Resume URL','https://example.test/old')],app);
 session.observe([q('Resume URL','https://example.test/final')],app);
 session.observe([q('Other question')],app);
 expect(session.values()).toHaveLength(1);expect(session.values()[0].value).toBe('https://example.test/final');
 session.clear();expect(session.values()).toHaveLength(0);
});
it('excludes sensitive controls and pre-existing page values',()=>{
 const session=new LearningSession();session.observe([q('Password','secret'),q('Credit card number','123'),q('Resume URL','https://old.test')],app);
 expect(session.values()).toHaveLength(0);
 session.observe([q('Password','other'),q('Resume URL','https://new.test')],app);
 expect(session.values().map(a=>a.question)).toEqual(['Resume URL']);
});
it('approved resume links persist through existing memory and reuse across wording and applications',async()=>{
 const state=emptyState();const db:Record<string,unknown>={candidate:state};
 vi.stubGlobal('chrome',{storage:{local:{get:async(key:string)=>({[key]:db[key]}),set:async(v:object)=>Object.assign(db,v)}}});
 const field={key:'r',label:'Your resume URL',type:'url',status:'recognized',canonical:'openQuestion'} as any;
 expect(await remember(field,'https://example.test/resume','https://jobs.test/one',false,{app,scope:'global-factual',origin:'learned-approved'})).toBe(true);
 const saved=await approvedAnswers();
 expect(findAnswers('Please provide your CV link',{...app,identity:'https://jobs.test/two',company:'B'},saved,state)[0].answer.value).toBe('https://example.test/resume');
 expect(Object.values(saved)[0].memory?.origin).toBe('learned-approved');
 const differentlyWorded={...field,label:'Please provide your CV link'};
 expect(await remember(differentlyWorded,'https://example.test/other','https://jobs.test/two',false,{app,scope:'global-factual',origin:'learned-approved'})).toBe(false);
 expect(await remember(differentlyWorded,'https://example.test/other','https://jobs.test/two',true,{app,scope:'global-factual',origin:'learned-approved'})).toBe(true);
 expect(Object.values(await approvedAnswers())).toHaveLength(1);
 expect(findAnswers('Your resume URL',{...app,identity:'new'},await approvedAnswers(),state)[0].answer.value).toBe('https://example.test/other');
 vi.unstubAllGlobals();
});
