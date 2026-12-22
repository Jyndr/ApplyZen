import {it,expect} from 'vitest';
import {answerKey} from '../src/answers';
it('scopes exact approved questions to an application path',()=>{expect(answerKey('Why us?','https://jobs.example/a#step2')).toBe(answerKey('Why us?','https://jobs.example/a'));expect(answerKey('Why us?','https://jobs.example/a')).not.toBe(answerKey('Why us?','https://jobs.example/b'));expect(answerKey('Why us?','https://jobs.example/a')).not.toBe(answerKey('Why you?','https://jobs.example/a'));});
it('keeps different job queries separate',()=>{expect(answerKey('Why us?','https://jobs.example/apply?job=1')).not.toBe(answerKey('Why us?','https://jobs.example/apply?job=2'));});
