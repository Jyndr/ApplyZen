import {it,expect} from 'vitest';
import {catalogue} from './benchmark/intent-catalogue';
it('keeps semantic requests and generated wording identities unique',()=>{
 expect(catalogue).toHaveLength(200);
 expect(new Set(catalogue.map(c=>c.fact)).size).toBe(200);
 const questions=catalogue.flatMap(c=>c.questions);
 expect(questions).toHaveLength(2000);
 expect(new Set(questions.map(q=>q.text)).size).toBe(2000);
});
