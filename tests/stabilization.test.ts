import { expect, it } from 'vitest';
import { blankKnowledge, knowledgeSchema } from '../src/features/profile/candidate-knowledge';
import { reconcileReview, pendingClaims } from '../src/features/profile/claim-review';
import { combineExtractions } from '../src/features/resume/combine-extractions';
import { answersEquivalent, resolveNameParts, splitInternationalPhone } from '../src/core/answers/candidate-identity';
import { DIRECT_PII_RE, LEGACY_SENSITIVE_RE } from '../src/ai/security';
import { classifyField } from '../src/core/questions/field-classifier';
import { buildFillPlan } from '../src/core/answers/answer-resolver';
import { contactMeaning, createMemory, findAnswers } from '../src/core/answers/answer-memory';
import { emptyState } from '../src/features/profile/candidate-model';
import { sourceFacts, technicalSupport } from '../src/ai/technical-evidence';
import { descriptor } from './benchmark/corpus';

const fields = (...labels: string[]) => labels.map(label => classifyField({ ...descriptor, key:label, label }));
it('preserves independent decisions on shared parser citations across storage normalization', () => {
  const k = blankKnowledge();
  const shared = { origin:'resume-extracted' as const, sourceId:'doc', excerpt:'Example College' };
  k.education = [{institution:'Example College', degree:'BSc', graduationYear:''}];
  k.provenance = {'education.0':shared, 'education.0.institution':shared, 'education.0.degree':shared};
  reconcileReview(k,['education.0.institution']);
  const saved = reconcileReview(knowledgeSchema.parse(k));
  expect(pendingClaims(saved).map(x=>x.path)).toEqual(['education.0.degree']);
  expect(buildFillPlan(fields('University','Degree'), saved).map(p => p.autoFillEligible)).toEqual([true,false]);
  reconcileReview(saved, ['education.0.degree']);
  expect(saved.provenance['education.0']).toMatchObject({origin:'user-reviewed',sourceId:'doc'});
  expect(pendingClaims(saved)).toEqual([]);
});
it('keeps missing local records when AI emits a reordered partial section', () => {
  const local = blankKnowledge(), ai = blankKnowledge();
  local.projects = [{name:'North',technologies:'Rust'},{name:'South',technologies:'Python'}];
  local.provenance = {'projects.0':{origin:'resume-extracted',excerpt:'North Rust'},
    'projects.1':{origin:'resume-extracted',excerpt:'South Python'}};
  ai.projects = [{name:'South',description:'Weather report'}];
  ai.provenance = {'projects.0':{origin:'ai-generated',sourceId:'resume'}};
  const k = reconcileReview(combineExtractions(ai,local).knowledge);
  expect(k.projects).toEqual([{name:'South',description:'Weather report',technologies:'Python'},local.projects[0]]);
  expect(k.provenance['projects.0.technologies'].excerpt).toBe('South Python');
  expect(k.provenance['projects.1.name'].excerpt).toBe('North Rust');
  expect(pendingClaims(k)).toHaveLength(5);
});
it('derives from reviewed family-first names and prefers independent evidence over a pending component', () => {
  const k = blankKnowledge();
  k.name = 'García, Inés'; k.firstName = 'Incorrect'; k.middleName = 'Luz';
  k.provenance = {name:{origin:'user-reviewed'},firstName:{origin:'ai-generated'},middleName:{origin:'user-provided'}};
  expect(buildFillPlan(fields('Given name','Middle name','Family name'),k).map(p => p.autoFillEligible && p.value))
    .toEqual(['Inés','Luz','García']);
  expect(k.firstName).toBe('Incorrect');
  delete k.firstName;
  for (const name of ['J Doe','María del Valle','Prince']) {
    k.name = name;
    expect(buildFillPlan(fields('First name','Last name'),k).some(p => p.autoFillEligible)).toBe(false);
  }
  k.name = 'Jean-Luc Nguyen'; k.lastName = 'Nguyen';
  expect(resolveNameParts(k).firstName).toBe('Jean-Luc');
});
it('uses country context conservatively and keeps unrelated URLs distinct', () => {
  expect(splitInternationalPhone('00447700900123')).toEqual({callingCode:'+44',national:'7700900123'});
  expect(splitInternationalPhone('00 44 (0)7700 900123')).toEqual({callingCode:'+44',national:'7700 900123'});
  const compare = (country: string) => answersEquivalent('+44 7700 900123','07700 900123',{canonical:'phone',country});
  expect(compare('United Kingdom')).toBe(true);
  expect(compare('Spain')).toBe(false);
  expect(compare('')).toBe(false);
  expect(answersEquivalent('https://www.linkedin.com/in/Example/','https://linkedin.com/in/example',{canonical:'linkedin'})).toBe(true);
  expect(answersEquivalent('https://example.test/ABC','https://example.test/abc',{canonical:'portfolio'})).toBe(false);
});
it('limits contact aliases to the candidate and the approved scope', () => {
  const state = emptyState(), app = {identity:'one',session:'a'}, other = {identity:'two',session:'b'};
  for (const label of ['Referee given name','Alternate mobile number','Emergency contact number','Work email'])
    expect(contactMeaning(label)).toBeUndefined();
  for (const [label,alias] of [['First name','Forename'],['Last name','Family name'],['Mobile number','Phone number']]) {
    const answer = {value:'test',question:label,scope:'test',savedAt:'today'};
    const scoped = {...answer,memory:createMemory(label,state,app,'application')};
    const approved = {...answer,memory:createMemory(label,state,app,'global-factual')};
    expect(findAnswers(alias,other,{scoped},state)).toEqual([]);
    expect(findAnswers(alias,other,{approved},state)).toEqual([{answer:approved,stale:undefined}]);
  }
  const k = blankKnowledge(); k.phone = '+1 2025550111';
  k.provenance.phone = {origin:'user-reviewed'};
  expect(buildFillPlan(fields('WhatsApp phone number','Phone or WhatsApp number'),k).map(p=>p.decision))
    .toEqual(['autofill','autofill']);
});
it('distinguishes an explicit personal account from the same words in repository documentation', () => {
  const description = 'I built a distributed cache using Redis.';
  const candidate = sourceFacts({id:'projects.0',text:JSON.stringify({name:'Cache',description})});
  const repo = sourceFacts({id:'report.cache.overview',text:description});
  expect(technicalSupport(description,[candidate])).toEqual({grounded:true});
  expect(technicalSupport(description,[repo]).error).toMatch(/authorship/);
  expect(technicalSupport(description,[sourceFacts({id:'projects.0',text:JSON.stringify({
    name:'Cache',description:'A distributed cache using Redis.'})})]).error).toMatch(/authorship/);
});
it('distinguishes a specific contribution from credit for an entire project', () => {
  const source = sourceFacts({id:'projects.0',text:JSON.stringify({name:'StreamCache',technologies:'Redis, Kafka, PostgreSQL',
    personalContributions:'I built the Redis caching layer and Kafka background queue.'})});
  expect(technicalSupport('I built StreamCache using Redis, Kafka, and PostgreSQL.',[source]).error).toMatch(/authorship/);
  expect(technicalSupport('I built the Redis caching layer and Kafka background queue.',[source])).toEqual({grounded:true});
});
it('does not fill an institution or a bare year into a requested attendance date', () => {
  const k = blankKnowledge();
  k.education = [{institution:'Example College', degree:'BSc', graduationYear:'2026'}];
  k.provenance = {'education.0':{origin:'user-reviewed'}};
  const questions = fields('University start date', 'When did you enter college?', 'Year of admission to school',
    'Expected graduation month and year', 'University graduation year', 'Institution');
  expect(buildFillPlan(questions,k).map(p => p.autoFillEligible && p.value))
    .toEqual([false,false,false,false,'2026','Example College']);
});
it('recognizes unqualified contact labels across languages without claiming third-party details', () => {
  const k = blankKnowledge();
  k.name = 'Sofia Marin'; k.email = 'sofia@example.test';
  k.provenance.name = k.provenance.email = {origin:'user-reviewed'};
  const questions = fields('Prénom', 'Nachname *', 'Apellidos', 'Adresse de courriel', 'Correo electrónico',
    'Apellido del supervisor', 'Courriel professionnel', 'Correo electrónico de referencia', 'Nom de famille du parent');
  expect(buildFillPlan(questions,k).map(p => p.autoFillEligible && p.value))
    .toEqual(['Sofia','Marin','Marin',k.email,k.email,false,false,false,false]);
  for (const q of questions) {
    expect(DIRECT_PII_RE.test(q.label) && LEGACY_SENSITIVE_RE.test(q.label)).toBe(true);
  }
  for (const q of questions.slice(5)) {
    expect(classifyField({...descriptor, label:q.label, autocomplete:'email', type:'email'}).canonical).toBeUndefined();
  }
  expect(contactMeaning('NACHNAME')).toBe(contactMeaning('Family name'));
  expect(contactMeaning('Apellido del supervisor')).toBeUndefined();
});
