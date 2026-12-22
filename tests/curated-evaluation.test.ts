import {it,expect} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {data,materializeQuestion} from './curated/materialize';
import {classifyField} from '../src/fields';
import {buildFillPlan} from '../src/match';
it('evaluates materialized curated cases and reports unimplemented cases separately',()=>{
 const rows=data.cases.map(spec=>{
 const setup=materializeQuestion(spec.id);
 if(!setup)return {...spec,outcome:'not_implemented',reason:'Dedicated setup and action oracle required'};
 const field=classifyField(setup.field),item=buildFillPlan([field],setup.knowledge)[0];
 const writes=item?.status==='ready'&&item.autoFillEligible===true;
 const correct=spec.expected_action==='fill'?writes&&item.value===spec.expected_value:spec.expected_action==='exclude'?field.status==='ignored'&&!item:(spec.expected_action==='ask'||spec.expected_action==='manual')?!writes: false;
 return {...spec,outcome:correct?(writes?'correct_autofill_proposal':'correct_abstention'):(writes?'incorrect_answer':'missing_capability'),actual:{classification:field.canonical??null,status:item?.status??field.status,value:writes?item.value:null},reason:correct?null:'Requires root-cause investigation; not classified as an AI requirement'};
 });
 const categories=Object.fromEntries([...new Set(rows.map(r=>r.category))].map(category=>{const subset=rows.filter(r=>r.category===category);return [category,Object.fromEntries([...new Set(subset.map(r=>r.outcome))].map(outcome=>[outcome,subset.filter(r=>r.outcome===outcome).length]))]}));
 mkdirSync('benchmark-results',{recursive:true});writeFileSync('benchmark-results/curated.json',JSON.stringify({categories,rows},null,2));
 expect(rows).toHaveLength(500);expect(new Set(rows.map(r=>r.id)).size).toBe(500);
 // Enumeration integrity only. A green runner is NOT a claim that its cases pass.
});
