import { describe, expect, it } from 'vitest';
import { questionKind, generalQuestion, prohibitsAi } from '../src/ai/question-policy';
import { requestsLink } from '../src/ai/answer-context';
import { connectionMessage, modelChoices, modelTierLabel, providerGuide } from '../src/ai/model-recommendations';
import { canAutomaticallyFill } from '../src/ai/automatic-fill';
import { knownPaperLink } from '../src/ai/general-knowledge';
import type { AiRequest, AiResult } from '../src/ai/answer-assistance';
import type { FillPlanItem } from '../src/core/answers/answer-resolver';
import type { UniversalQuestion } from '../src/core/questions/question-model';

const baseQuestion = (text: string, overrides: Partial<UniversalQuestion> = {}): UniversalQuestion => ({
  id: 'q1',
  order: 0,
  originalText: text,
  normalizedText: text.toLowerCase(),
  questionType: 'textarea',
  options: [],
  required: 'required',
  instructions: '',
  sectionContext: '',
  validation: {},
  limits: {},
  hasControl: true,
  controlKey: 'k1',
  frameId: 0,
  frameUrl: 'https://example.test/apply',
  documentId: 'doc-1',
  strategies: ['explicit-association'],
  evidence: [],
  certainty: 'clear',
  answerState: 'empty',
  autofillStatus: 'supported',
  ...overrides
});

const baseItem = (overrides: Partial<FillPlanItem> = {}): FillPlanItem =>
  ({
    key: 'k1',
    label: 'Question',
    type: 'textarea',
    status: 'missing',
    value: '',
    displayValue: '',
    decision: 'abstain',
    selected: false,
    autoFillEligible: false,
    ...overrides
  }) as FillPlanItem;

const baseRequest = (text: string, general = false): AiRequest => ({
  applicationIdentity: 'app-1',
  applicationSession: 'page-1',
  question: { id: 'q1', text, general, options: [], limits: {} },
  evidence: general ? [] : [{ id: 'projects.0', text: 'Cloud storage backend with Kafka.' }],
  previousAnswers: []
});

const validResult = (overrides: Partial<AiResult> = {}): AiResult =>
  ({
    questionId: 'q1',
    interpretation: {
      intent: 'answer',
      requiredInformation: [],
      jobDependent: false,
      expectedFormat: 'paragraph',
      constraints: []
    },
    proposedAnswer: 'My project uses Kafka for asynchronous processing.',
    supportingEvidenceIds: ['projects.0'],
    unsupportedClaims: [],
    uncertainClaims: [],
    clarificationRequired: false,
    provenance: 'evidence-backed',
    confidence: 'high',
    ...overrides
  }) as AiResult;

describe('question policy and categories', () => {
  it('classifies all nine question categories accurately', () => {
    expect(questionKind('Expected salary')).toBe('personal-fact');
    expect(questionKind('Preferred work location')).toBe('preference');
    expect(questionKind('Describe a difficult technical challenge')).toBe('experience');
    expect(questionKind('Describe a project, technologies, challenge and result.')).toBe('experience');
    expect(questionKind('Why should we hire you?')).toBe('candidate-description');
    expect(questionKind('What is Kafka used for?')).toBe('general');
    expect(questionKind('What does Docker do?')).toBe('general');
    expect(questionKind('What is Reed–Solomon erasure coding?')).toBe('general');
    expect(questionKind('Compare Redis and MongoDB.')).toBe('technical');
    expect(questionKind('How would you design a rate limiter?')).toBe('hypothetical');
    expect(questionKind('Share one research paper on LLMs with a link.')).toBe('reference');
    expect(questionKind('How did you use Kafka in your project and how does it compare to a queue?')).toBe('mixed');
    expect(generalQuestion('What is the role of attention in Transformers?')).toBe(true);
    expect(generalQuestion('Describe a technical accomplishment')).toBe(false);
  });

  it('requests paper links only when explicitly asking for a link or URL', () => {
    expect(requestsLink('Reason for recommending the LLM research paper')).toBe(false);
    expect(requestsLink('Recommend a research paper')).toBe(false);
    expect(requestsLink('LLM research paper URL')).toBe(true);
    expect(requestsLink('Share one research paper on LLMs that every AI engineer should read. Include a link.')).toBe(true);
    expect(knownPaperLink('Share an LLM paper', 'https://arxiv.org/abs/1706.03762', 'Attention Is All You Need https://arxiv.org/abs/1706.03762')).toBe(true);
    expect(knownPaperLink('Share an LLM paper', 'https://example.invalid/paper', 'Fake paper')).toBe(false);
  });

  it('detects explicit AI bans without flagging job-requirement prose', () => {
    expect(prohibitsAi('Do not use AI-generated answers on this application.')).toBe(true);
    expect(prohibitsAi('ChatGPT answers are not permitted.')).toBe(true);
    expect(prohibitsAi('Without AI assistance please.')).toBe(true);
    expect(prohibitsAi('No AI experience required for this internship.')).toBe(false);
    expect(prohibitsAi('We do not build AI products.')).toBe(false);
    expect(prohibitsAi('No prior AI knowledge needed.')).toBe(false);
  });
});

describe('provider onboarding recommendations and errors', () => {
  it('uses official key pages and recommends eligible models with accurate billing guidance', () => {
    expect(providerGuide.gemini.keys).toBe('https://aistudio.google.com/apikey');
    expect(providerGuide.openai.keys).toBe('https://platform.openai.com/api-keys');
    expect(providerGuide.openrouter.keys).toBe('https://openrouter.ai/settings/keys');
    expect(providerGuide.openai.hint).toMatch(/no ongoing free API tier/i);
    expect(providerGuide.openai.hint).toMatch(/separate from ChatGPT/i);

    const gemini = modelChoices('gemini', [
      { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite' },
      { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash (deprecated)' },
      { id: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro' },
      { id: 'gemini-experimental-custom', name: 'Custom' }
    ]);
    // The Gemini shortlist prefers a lightweight model for a billing-enabled project.
    expect(gemini.map((c) => c.model.id)).toEqual(['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.1-pro']);
    expect(gemini[0].label).toMatch(/use paid billing/i);
    expect(modelTierLabel('gemini', { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' })).toMatch(/deprecated/i);

    const openai = modelChoices('openai', [
      { id: 'gpt-5.4-mini', name: 'gpt-5.4-mini' },
      { id: 'gpt-5.4-nano', name: 'gpt-5.4-nano' },
      { id: 'gpt-5.4', name: 'gpt-5.4' }
    ]);
    expect(openai.map((c) => c.model.id)).toEqual(['gpt-5.4-nano', 'gpt-5.4-mini', 'gpt-5.4']);
    expect(openai.every((c) => /paid api/i.test(c.label))).toBe(true);

    const openrouter = modelChoices('openrouter', [
      { id: 'vendor/paid', name: 'Paid', contextLength: 64000, promptPrice: 0.0001, outputPrice: 0.0002 },
      { id: 'vendor/free', name: 'Free', contextLength: 64000, promptPrice: 0, outputPrice: 0 },
      { id: 'openrouter/free', name: 'Free Models Router', contextLength: 128000, promptPrice: 0, outputPrice: 0 },
      { id: 'vendor/tiny', name: 'Tiny', contextLength: 4096, promptPrice: 0, outputPrice: 0 }
    ]);
    // openrouter/free router first, then $0 32k+ model, then economical paid upgrade.
    expect(openrouter.map((c) => c.model.id)).toEqual(['openrouter/free', 'vendor/free', 'vendor/paid']);
    expect(openrouter[0].label).toMatch(/free tier/i);
    expect(openrouter[1].label).toMatch(/free tier/i);
    expect(openrouter[2].label).toMatch(/paid/i);
  });

  it('maps technical provider errors to plain user messages', () => {
    expect(connectionMessage('HTTP 401 rejected the API key')).toMatch(/rejected this API key/i);
    expect(connectionMessage('402 insufficient_quota billing')).toMatch(/billing/i);
    expect(connectionMessage('429 rate limit exceeded')).toMatch(/usage limit/i);
    expect(connectionMessage('404 structured output unsupported')).toMatch(/unavailable|answer format/i);
    expect(connectionMessage('Failed to fetch')).toMatch(/Unable to connect/i);
    expect(connectionMessage('Invalid unlock secret')).toMatch(/protection password/i);
  });
});

describe('automatic AI fill eligibility', () => {
  it('allows safe verified grounded and general answers and blocks risky items', () => {
    expect(
      canAutomaticallyFill(
        baseQuestion('Why should we hire you?'),
        baseItem(),
        baseRequest('Why should we hire you?'),
        validResult(),
        ['projects.0']
      )
    ).toBe(true);

    expect(
      canAutomaticallyFill(
        baseQuestion('What is Kafka used for?'),
        baseItem(),
        baseRequest('What is Kafka used for?', true),
        validResult({ proposedAnswer: 'Kafka distributes event streams.', supportingEvidenceIds: [] }),
        []
      )
    ).toBe(true);

    // Unverified evidence ID blocks auto-fill.
    expect(
      canAutomaticallyFill(
        baseQuestion('Why should we hire you?'),
        baseItem(),
        baseRequest('Why should we hire you?'),
        validResult(),
        []
      )
    ).toBe(false);

    // Unverified references and personal preferences stay in review.
    expect(
      canAutomaticallyFill(
        baseQuestion('Share one research paper on LLMs.'),
        baseItem(),
        baseRequest('Share one research paper on LLMs.', true),
        validResult({ supportingEvidenceIds: [] }),
        []
      )
    ).toBe(false);
    expect(
      canAutomaticallyFill(
        baseQuestion('Preferred work mode'),
        baseItem(),
        baseRequest('Preferred work mode'),
        validResult(),
        ['projects.0']
      )
    ).toBe(false);

    // Sensitive/legal/conflicting/stale/inference/filled states block auto-fill.
    expect(
      canAutomaticallyFill(
        baseQuestion('I certify this information is accurate.'),
        baseItem(),
        baseRequest('I certify this information is accurate.'),
        validResult(),
        ['projects.0']
      )
    ).toBe(false);
    expect(
      canAutomaticallyFill(
        baseQuestion('Why should we hire you?'),
        baseItem({ note: 'Saved answer is outdated or needs review' }),
        baseRequest('Why should we hire you?'),
        validResult(),
        ['projects.0']
      )
    ).toBe(false);
    expect(
      canAutomaticallyFill(
        baseQuestion('Why should we hire you?'),
        baseItem(),
        baseRequest('Why should we hire you?'),
        validResult({ provenance: 'reasonable-inference' } as Partial<AiResult>),
        ['projects.0']
      )
    ).toBe(false);
    expect(
      canAutomaticallyFill(
        baseQuestion('Why should we hire you?', { answerState: 'has-value' }),
        baseItem(),
        baseRequest('Why should we hire you?'),
        validResult(),
        ['projects.0']
      )
    ).toBe(false);
  });
});
