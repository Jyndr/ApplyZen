import {it,expect} from 'vitest';
import {emptyState,type Report} from '../src/model';
import {knowledgeEntries,retrieve} from '../src/retrieval';
it('measures top-1 and top-3 retrieval on labelled synthetic project questions',()=>{
 const s=emptyState();
 const reports=[['storage','replication sharding fault recovery consensus'],['interface','aria keyboard screen readers accessibility'],['speed','latency caching profiling performance'],['delivery','docker kubernetes ci deployment'],['quality','tests coverage vitest testing'],['identity','oauth sessions authentication'],['data','sql postgresql database'],['team','mentoring led leadership']];
 for(const [id,overview] of reports)s.projects.push({id,approvedAt:'2026-01-01',report:{title:id,repository:'https://example.test/'+id,overview,functionality:[],technologies:[],architecture:'',implementation:'',decisions:[],challenges:[],security:'',performance:'',testing:'',limitations:[],personalContributions:[],sources:[{path:'README.md',claim:overview}]} as Report});
 const labels=[['Describe your distributed systems experience','storage'],['How did you improve accessibility?','interface'],['Explain a performance improvement','speed'],['What was your deployment approach?','delivery'],['Describe testing in your projects','quality'],['How did you implement authentication?','identity'],['Tell us about database experience','data'],['Give an example of leadership','team'],['How did you improve scalability?','storage'],['Describe reliability work','storage']];
 let top1=0,top3=0;for(const [question,id] of labels){const hits=retrieve(question,knowledgeEntries(s));if(hits[0]?.source==='project:'+id)top1++;if(hits.slice(0,3).some(h=>h.source==='project:'+id))top3++;}
 console.log(JSON.stringify({fixture:'retrieval-labelled-projects',questions:labels.length,top1:top1/labels.length,recallAt3:top3/labels.length}));
 expect(top1).toBe(labels.length);expect(top3).toBe(labels.length);
 expect(retrieve('quantum optics',knowledgeEntries(s))).toHaveLength(0);
});
