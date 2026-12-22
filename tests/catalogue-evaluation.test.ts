import {it,expect} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {catalogue} from './benchmark/intent-catalogue';
import {expectedCatalogueAnswer} from './benchmark/catalogue-oracle';
import {candidates,descriptor} from './benchmark/corpus';
import {classifyField} from '../src/fields';
import {buildFillPlan} from '../src/match';
it('evaluates every catalogue question and candidate against independent answer expectations',()=>{
 const rows=candidates().flatMap((candidate,candidateIndex)=>catalogue.flatMap(intent=>intent.questions.map(question=>{
 const expected=expectedCatalogueAnswer(intent.id,candidate);
 const field=classifyField({...descriptor,label:question.text});
 const item=buildFillPlan([field],candidate)[0];
 const populated=item?.status==='ready'&&item.autoFillEligible;
 const correct=expected.kind==='answer'?populated&&item.value===expected.value:!populated;
 return {candidateIndex,intent:intent.id,question:question.text,expected,actual:populated?item.value:null,classification:field.canonical??null,correct:Boolean(correct),failure:correct?null:populated?'Incorrect populated answer — root cause pending review':'Missing deterministic logic',rootCauseVerified:false};
 })));
 mkdirSync('benchmark-results',{recursive:true});
 const summary={intents:catalogue.length,questions:catalogue.flatMap(c=>c.questions).length,candidateQuestionPairs:rows.length,correct:rows.filter(r=>r.correct).length,incorrectPopulated:rows.filter(r=>!r.correct&&r.actual!==null).length,missingAnswers:rows.filter(r=>!r.correct&&r.actual===null).length,aiRequirementRate:null,wordingMethod:'Ten shared authored request frames per intent; not independently authored paraphrases',failures:rows.filter(r=>!r.correct)};
 writeFileSync('benchmark-results/catalogue.json',JSON.stringify(summary,null,2));
 // Evaluation records failures; this test validates complete enumeration, not product accuracy.
 expect(rows.length).toBe(20000);
});
