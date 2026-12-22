import { it, expect } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { classifyField } from '../src/fields';
import { buildFillPlan } from '../src/match';
import { candidates, descriptor, development, heldout, rng } from './benchmark/corpus';

it('records a reproducible independent deterministic baseline',()=>{
 const seed=Number(process.env.BENCHMARK_SEED||20261222), random=rng(seed);
 const profiles=candidates(), count=Number(process.env.BENCHMARK_CASES||10000);
 const failures:unknown[]=[]; let correct=0, unsafe=0, abstentions=0;
 const start=performance.now();
 for(let i=0;i<count;i++) {
  const split=i%5===0?'heldout':'development'; const corpus=split==='heldout'?heldout:development;
  const [label,expected]=corpus[Math.floor(random()*corpus.length)];
  const variation=Math.floor(random()*3); const question=variation===0?label:variation===1?label.toUpperCase():`${label} *`;
  const candidate=profiles[Math.floor(random()*profiles.length)];
  const raw={...descriptor,label:question,key:`seed-${seed}-${i}`};
  const actual=classifyField(raw); const plan=buildFillPlan([actual],candidate)[0];
  const classification=actual.canonical??null; const ok=classification===expected;
  if(ok)correct++; if(expected===null&&!plan?.autoFillEligible)abstentions++;
  if(expected===null&&plan?.autoFillEligible)unsafe++;
  if(!ok)failures.push({i,split,question,expected,actual:classification,rootCause:'classification implementation limitation'});
 }
 const report={seed,cases:count,independentIntents:development.length+heldout.length,syntheticProfiles:profiles.length,classificationCorrect:correct,classificationAccuracy:correct/count,unsafeFillProposals:unsafe,correctAbstentions:abstentions,elapsedMs:performance.now()-start,aiRequirementRate:null,limitations:['Variants are not independent labelled intents','Answer correctness, browser metrics and resource lifecycle are not measured by this runner','Failures do not establish a genuine AI requirement'],failures};
 mkdirSync('benchmark-results',{recursive:true});writeFileSync('benchmark-results/deterministic.json',JSON.stringify(report,null,2));
 expect(profiles).toHaveLength(10); expect(unsafe,JSON.stringify(failures.slice(0,10))).toBe(0);
});
