import {it,expect} from 'vitest';
import {classifyField} from '../src/fields';
import {buildFillPlan} from '../src/match';
import {data,materializeQuestion} from './curated/materialize';
it('does not substitute primary facts for alternate contacts or residence meanings',()=>{
 for(const id of ['AP-025','AP-027','AP-028','AP-033','AP-034','AP-047','AP-050','AP-051','AP-057']){
 const setup=materializeQuestion(id)!;const spec=data.cases.find(c=>c.id===id)!;
 const item=buildFillPlan([classifyField(setup.field)],setup.knowledge)[0];
 if(spec.expected_action==='fill'){expect(item.autoFillEligible,id).toBe(true);expect(item.value,id).toBe(spec.expected_value)}
 else expect(item.autoFillEligible,id).not.toBe(true);
 }
});
