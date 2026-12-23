import {expect,it} from 'vitest';
import {blankKnowledge} from '../src/knowledge';
import {needsAiResumeInterpretation,validateResumeResult,mergeResumeSuggestions} from '../src/ai-resume';
import type {Source} from '../src/model';
const source:Source={id:'doc-1',name:'resume.txt',hash:'hash',text:'Alex Example\nPROJECTS\nCache system using Redis\nEDUCATION\nExample University',links:[],warnings:[],pages:1,importedAt:''};
it('uses AI only for incomplete structured interpretation and keeps each suggestion unreviewed',()=>{
 const k=blankKnowledge();k.name='Existing Name';
 expect(needsAiResumeInterpretation(source,k)).toBe(true);
 const result=validateResumeResult({facts:[{path:'name',value:'Alex Example',sourceExcerpt:'Alex Example',uncertain:false},{path:'projects.0.name',value:'Cache system',sourceExcerpt:'Cache system using Redis',uncertain:true},{path:'skills.0',value:'Redis',sourceExcerpt:'Redis',uncertain:false}],warnings:[]},source);
 const merged=mergeResumeSuggestions(k,result,source);
 expect(merged.name).toBe('Existing Name');expect(merged.projects[0].name).toBe('Cache system');expect(merged.skills).toEqual(['Redis']);
 expect(merged.provenance['projects.0']).toEqual({origin:'ai-generated',sourceId:'doc-1',excerpt:'Cache system using Redis'});
});
it('rejects forged citations, unsupported fields and inferred authorship',()=>{
 expect(()=>validateResumeResult({facts:[{path:'name',value:'Someone',sourceExcerpt:'Not in document',uncertain:false}],warnings:[]},source)).toThrow(/absent/);
 expect(()=>validateResumeResult({facts:[{path:'projects.0.personalContributions',value:'I led it',sourceExcerpt:'Cache system using Redis',uncertain:false}],warnings:[]},source)).toThrow(/unsupported/);
 expect(()=>validateResumeResult({facts:[{path:'password',value:'secret',sourceExcerpt:'Redis',uncertain:false}],warnings:[]},source)).toThrow(/unsupported/);
 expect(()=>validateResumeResult({facts:[{path:'skills.0',value:'Kubernetes',sourceExcerpt:'Redis',uncertain:false}],warnings:[]},source)).toThrow(/absent/);
 expect(()=>validateResumeResult({facts:[{path:'education.0.graduationYear',value:'2027',sourceExcerpt:'Example University',uncertain:false}],warnings:[]},source)).toThrow(/number/);
});
