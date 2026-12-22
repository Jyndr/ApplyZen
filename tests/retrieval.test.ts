import {it,expect} from 'vitest';
import {emptyState} from '../src/model';
import {knowledgeEntries,retrieve,reusableAnswers,prepareAnswerContext} from '../src/retrieval';
it('ranks related project evidence and separates unreviewed documents',()=>{
 const s=emptyState();s.knowledge!.projects=[{name:'Store',description:'replication fault tolerance'},{name:'Design',description:'CSS colors'}];
 s.documents=[{id:'doc',name:'resume',hash:'x',text:'distributed systems',links:[],warnings:[],pages:1,importedAt:''}];
 const result=prepareAnswerContext('distributed systems',s);
 expect(result.knowledge[0].id).toBe('projects.0');
 expect(result.needsReview[0].id).toBe('document.doc');
 expect(retrieve('CSS',knowledgeEntries(s))[0].id).toBe('projects.1');
});
it('rejects cross-company, changed-source, expired and different-meaning answers',()=>{
 const entry={id:'notes',text:'Available June',source:'notes',approved:true};
 const a={question:'When can you start?',value:'June',scope:'company' as const,context:'Acme',approvedAt:'2026-01-01',sources:{notes:entry.text}};
 expect(reusableAnswers(a.question,'company','Other',[a],[entry])).toHaveLength(0);
 expect(reusableAnswers(a.question,'company','Acme',[a],[entry])).toHaveLength(1);
 expect(reusableAnswers(a.question,'company','Acme',[a],[{...entry,text:'July'}])).toHaveLength(0);
 expect(reusableAnswers('When did you start?','company','Acme',[a],[entry])).toHaveLength(0);
 expect(reusableAnswers(a.question,'company','Acme',[{...a,expiresAt:'2000-01-01'}],[entry])).toHaveLength(0);
});



