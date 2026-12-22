import {it,expect} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {classifyField} from '../src/fields';
import {buildFillPlan} from '../src/match';
import {candidates,descriptor} from './benchmark/corpus';
import {answerCases} from './benchmark/oracle';

it('checks populated values independently from classification across every synthetic candidate',()=>{
 const rows=candidates().flatMap((candidate,candidateIndex)=>answerCases(candidate).map(c=>{
 const field=classifyField({...descriptor,label:c.question});
 const item=buildFillPlan([field],candidate)[0];
 const populated=Boolean(item?.autoFillEligible&&item.status==='ready');
 const answerCorrect=c.expected.kind==='answer'?populated&&item.value===c.expected.value:!populated;
 return {candidateIndex,...c,actualClassification:field.canonical??null,actualValue:populated?item.value:null,answerCorrect,classificationCorrect:(field.canonical??null)===c.canonical};
 }));
 mkdirSync('benchmark-results',{recursive:true});
 writeFileSync('benchmark-results/answers.json',JSON.stringify({cases:rows.length,correct:rows.filter(r=>r.answerCorrect).length,rows},null,2));
 expect(rows.filter(r=>!r.answerCorrect)).toEqual([]);
});
