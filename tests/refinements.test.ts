import { describe, expect, it } from 'vitest';
import { createMemory } from '../src/core/answers/answer-memory';
import { buildFillPlan } from '../src/core/answers/answer-resolver';
import { classifyField, type RawFieldDescriptor } from '../src/core/questions/field-classifier';
import { blankKnowledge, knowledgeSchema } from '../src/features/profile/candidate-knowledge';
import { emptyState } from '../src/features/profile/candidate-model';
import { canLearnClaim, pendingClaims, reconcileReview } from '../src/features/profile/claim-review';
import { buildPagePlan } from '../src/ui/application/page-plan';
import { descriptor } from './benchmark/corpus';

describe('WhatsApp contact resolution', () => {
  const contact = (overrides: Partial<RawFieldDescriptor> = {}) =>
    classifyField({ ...descriptor, label: 'WhatsApp Contact Number', type: 'tel', ...overrides });
  const mobile = '+44 7700 900123';
  const remembered = '+44 7700 900456';
  const separate = '+44 7700 900789';

  it('prefers the saved WhatsApp number, then equivalent confirmed memory, then mobile', () => {
    const savedState = emptyState();
    const knowledgeDraft = savedState.knowledge!;
    knowledgeDraft.phone = mobile;
    const context = { identity: 'form', session: 'session', role: '', company: '' };
    const question = 'Mobile Number Registered on WhatsApp';
    const answer = {
      question, value: remembered, savedAt: new Date().toISOString(), scope: 'contact',
      memory: createMemory(question, savedState, context, 'global-factual')
    };
    const plan = (field: ReturnType<typeof contact>, withMemory = true) =>
      buildPagePlan({
        savedState, knowledgeDraft, context, answers: withMemory ? { answer } : {},
        frameCount: 1, allDetectedFields: [field], allQuestions: [], fieldFrameMap: new Map(),
        drafts: new Map(), outcomes: new Map()
      })[0];
    expect(plan(contact(), false)).toMatchObject({ value: mobile, autoFillEligible: true });
    expect(plan(contact())).toMatchObject({ value: remembered, autoFillEligible: true });
    expect(plan(contact({ label: 'Phone number', instructions: 'Registered with WhatsApp' })).value).toBe(remembered);
    knowledgeDraft.whatsapp = separate;
    expect(plan(contact())).toMatchObject({ value: separate, autoFillEligible: true });
    expect(plan(contact({ label: 'Phone number' })).value).toBe(mobile);
    expect(plan(contact({ instructions: 'Confirm you joined the group' })).autoFillEligible).toBe(false);
  });

  it('respects fixed digit counts, separate calling codes and missing or unreviewed information', () => {
    const k = blankKnowledge();
    const resolve = (field: Partial<RawFieldDescriptor> = {}, split = false) =>
      buildFillPlan([contact(field)], k, { hasCountryCodeField: split })[0];
    expect(resolve().autoFillEligible).toBe(false);
    k.phone = mobile;
    k.provenance.phone = { origin: 'resume-extracted' };
    expect(resolve().autoFillEligible).toBe(false);
    k.provenance.phone.origin = 'user-reviewed';
    expect(resolve({}, true).value).toBe('7700900123');
    expect(resolve({ type: 'number' }).value).toBe('447700900123');
    expect(resolve({ maxLength: 10 }).value).toBe('7700900123');
    expect(resolve({ pattern: '^[0-9]{10}$' }).value).toBe('7700900123');
    expect(resolve({ label: 'WhatsApp number (10 digits only)' }).value).toBe('7700900123');
    expect(resolve({ pattern: '[0-9]{8}' }).autoFillEligible).toBe(false);
    expect(resolve({ instructions: 'Include country code', maxLength: 10 }).autoFillEligible).toBe(false);
    k.phone = '7700900123';
    expect(resolve({ instructions: 'Include country code' }).autoFillEligible).toBe(false);
  });
});

it('one profile review keeps unknown, unsupported and uncertain values pending with their provenance', () => {
  const profile = knowledgeSchema.parse({
    ...blankKnowledge(), skills: ['TypeScript', 'Unknown', 'Python', 'Redis', 'Go'],
    provenance: Object.fromEntries(['TypeScript', 'Unknown', 'Java', 'Redis', 'Go'].map((excerpt, i) =>
      ['skills.' + i, { origin: 'ai-generated', sourceId: 'doc', sourceHash: 'hash',
        excerpt, explicit: i !== 2, uncertain: i === 3, confidence: i === 4 ? 'low' : 'high' }]))
  });
  const selected = pendingClaims(profile).filter(canLearnClaim).map(c => c.path);
  expect(selected).toEqual(['skills.0']);
  reconcileReview(profile, selected);
  expect(profile.provenance['skills.0']).toMatchObject({
    origin: 'ai-generated-and-user-approved', sourceId: 'doc', sourceHash: 'hash',
    confidence: 'high', excerpt: 'TypeScript'
  });
  expect(pendingClaims(profile).map(c => c.value)).toEqual(['Unknown', 'Python', 'Redis', 'Go']);
  expect(profile.provenance['skills.3'].uncertain).toBe(true);
});
