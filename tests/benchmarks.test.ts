import { describe, expect, it } from 'vitest';
import { candidates, descriptor, development, heldout, rng } from './benchmark/corpus';
import { buildFillPlan } from '../src/core/answers/answer-resolver';
import { classifyField } from '../src/core/questions/field-classifier';
import { mkdirSync, writeFileSync } from 'node:fs';
import { catalogue } from './benchmark/intent-catalogue';
import { expectedCatalogueAnswer } from './benchmark/catalogue-oracle';
import { data, materializeQuestion } from './curated/materialize';
import { knowledgeEntries, retrieve } from '../src/core/answers/retrieval';
import { emptyState, type Report } from '../src/features/profile/candidate-model';

describe('deterministic benchmark', () => {
  it('records a reproducible independent deterministic baseline', () => {
    const seed = Number(process.env.BENCHMARK_SEED || 20261222),
      random = rng(seed);
    const profiles = candidates(),
      count = Number(process.env.BENCHMARK_CASES || 10000);
    const failures: unknown[] = [];
    let correct = 0,
      unsafe = 0,
      abstentions = 0;
    const start = performance.now();
    for (let i = 0; i < count; i++) {
      const split = i % 5 === 0 ? 'heldout' : 'development';
      const corpus = split === 'heldout' ? heldout : development;
      const [label, expected] = corpus[Math.floor(random() * corpus.length)];
      const variation = Math.floor(random() * 3);
      const question = variation === 0 ? label : variation === 1 ? label.toUpperCase() : `${label} *`;
      const candidate = profiles[Math.floor(random() * profiles.length)];
      const raw = { ...descriptor, label: question, key: `seed-${seed}-${i}` };
      const actual = classifyField(raw);
      const plan = buildFillPlan([actual], candidate)[0];
      const classification = actual.canonical ?? null;
      const ok = classification === expected;
      if (ok) correct++;
      if (expected === null && !plan?.autoFillEligible) abstentions++;
      if (expected === null && plan?.autoFillEligible) unsafe++;
      if (!ok)
        failures.push({
          i,
          split,
          question,
          expected,
          actual: classification,
          rootCause: 'classification implementation limitation'
        });
    }
    const report = {
      seed,
      cases: count,
      independentIntents: development.length + heldout.length,
      syntheticProfiles: profiles.length,
      classificationCorrect: correct,
      classificationAccuracy: correct / count,
      unsafeFillProposals: unsafe,
      correctAbstentions: abstentions,
      elapsedMs: performance.now() - start,
      aiRequirementRate: null,
      limitations: [
        'Variants are not independent labelled intents',
        'Answer correctness, browser metrics and resource lifecycle are not measured by this runner',
        'Failures do not establish a genuine AI requirement'
      ],
      failures
    };
    mkdirSync('benchmark-results', { recursive: true });
    writeFileSync('benchmark-results/deterministic.json', JSON.stringify(report, null, 2));
    expect(profiles).toHaveLength(10);
    expect(unsafe, JSON.stringify(failures.slice(0, 10))).toBe(0);
  });
});

describe('benchmark catalogue', () => {
  it('keeps semantic requests and generated wording identities unique', () => {
    expect(catalogue).toHaveLength(200);
    expect(new Set(catalogue.map((c) => c.fact)).size).toBe(200);
    const questions = catalogue.flatMap((c) => c.questions);
    expect(questions).toHaveLength(2000);
    expect(new Set(questions.map((q) => q.text)).size).toBe(2000);
  });
});

describe('catalogue evaluation', () => {
  it('evaluates every catalogue question and candidate against independent answer expectations', () => {
    const rows = candidates().flatMap((candidate, candidateIndex) =>
      catalogue.flatMap((intent) =>
        intent.questions.map((question) => {
          const expected = expectedCatalogueAnswer(intent.id, candidate);
          const field = classifyField({ ...descriptor, label: question.text });
          const item = buildFillPlan([field], candidate)[0];
          const populated = item?.status === 'ready' && item.autoFillEligible;
          const correct = expected.kind === 'answer' ? populated && item.value === expected.value : !populated;
          return {
            candidateIndex,
            intent: intent.id,
            question: question.text,
            expected,
            actual: populated ? item.value : null,
            classification: field.canonical ?? null,
            correct: Boolean(correct),
            failure: correct
              ? null
              : populated
                ? 'Incorrect populated answer — root cause pending review'
                : 'Missing deterministic logic',
            rootCauseVerified: false
          };
        })
      )
    );
    mkdirSync('benchmark-results', { recursive: true });
    const summary = {
      intents: catalogue.length,
      questions: catalogue.flatMap((c) => c.questions).length,
      candidateQuestionPairs: rows.length,
      correct: rows.filter((r) => r.correct).length,
      incorrectPopulated: rows.filter((r) => !r.correct && r.actual !== null).length,
      missingAnswers: rows.filter((r) => !r.correct && r.actual === null).length,
      aiRequirementRate: null,
      wordingMethod: 'Ten shared authored request frames per intent; not independently authored paraphrases',
      failures: rows.filter((r) => !r.correct)
    };
    writeFileSync('benchmark-results/catalogue.json', JSON.stringify(summary, null, 2));
    // Evaluation records failures; this test validates complete enumeration, not product accuracy.
    expect(rows.length).toBe(20000);
  });
});

describe('curated evaluation', () => {
  it('evaluates materialized curated cases and reports unimplemented cases separately', () => {
    const rows = data.cases.map((spec) => {
      const setup = materializeQuestion(spec.id);
      if (!setup)
        return { ...spec, outcome: 'not_implemented', reason: 'Dedicated setup and action oracle required' };
      const field = classifyField(setup.field),
        item = buildFillPlan([field], setup.knowledge)[0];
      const writes = item?.status === 'ready' && item.autoFillEligible === true;
      const proposed = setup.field.multiple ? item?.value.split(', ').join('; ') : item?.matchedOption || item?.value;
      const correct =
        spec.expected_action === 'preserve'
          ? !writes && item?.status === 'existing' && item.displayValue === setup.field.currentValue
          : spec.expected_action === 'fill'
          ? writes && proposed === spec.expected_value
          : spec.expected_action === 'exclude'
            ? field.status === 'ignored' && !item
            : spec.expected_action === 'ask' || spec.expected_action === 'manual'
              ? !writes
              : false;
      return {
        ...spec,
        outcome: correct
          ? writes
            ? 'correct_autofill_proposal'
            : 'correct_abstention'
          : writes
            ? 'incorrect_answer'
            : 'missing_capability',
        actual: {
          classification: field.canonical ?? null,
          status: item?.status ?? field.status,
          value: writes ? proposed : null
        },
        reason: correct ? null : 'Requires root-cause investigation; not classified as an AI requirement'
      };
    });
    const categories = Object.fromEntries(
      [...new Set(rows.map((r) => r.category))].map((category) => {
        const subset = rows.filter((r) => r.category === category);
        return [
          category,
          Object.fromEntries(
            [...new Set(subset.map((r) => r.outcome))].map((outcome) => [
              outcome,
              subset.filter((r) => r.outcome === outcome).length
            ])
          )
        ];
      })
    );
    mkdirSync('benchmark-results', { recursive: true });
    writeFileSync('benchmark-results/curated.json', JSON.stringify({ categories, rows }, null, 2));
    expect(rows).toHaveLength(500);
    expect(new Set(rows.map((r) => r.id)).size).toBe(500);
    expect(rows.filter(r => ['incorrect_answer', 'missing_capability'].includes(r.outcome))).toEqual([]);
    expect(rows.filter(r => r.outcome !== 'not_implemented').length).toBeGreaterThanOrEqual(160);
  });
});

describe('retrieval benchmark', () => {
  it('measures top-1 and top-3 retrieval on labelled synthetic project questions', () => {
    const s = emptyState();
    const reports = [
      ['storage', 'replication sharding fault recovery consensus'],
      ['interface', 'aria keyboard screen readers accessibility'],
      ['speed', 'latency caching profiling performance'],
      ['delivery', 'docker kubernetes ci deployment'],
      ['quality', 'tests coverage vitest testing'],
      ['identity', 'oauth sessions authentication'],
      ['data', 'sql postgresql database'],
      ['team', 'mentoring led leadership']
    ];
    for (const [id, overview] of reports)
      s.projects.push({
        id,
        approvedAt: '2026-01-01',
        report: {
          title: id,
          repository: 'https://example.test/' + id,
          overview,
          functionality: [],
          technologies: [],
          architecture: '',
          implementation: '',
          decisions: [],
          challenges: [],
          security: '',
          performance: '',
          testing: '',
          limitations: [],
          personalContributions: [],
          sources: [{ path: 'README.md', claim: overview }]
        } as Report
      });
    const labels = [
      ['Describe your distributed systems experience', 'storage'],
      ['How did you improve accessibility?', 'interface'],
      ['Explain a performance improvement', 'speed'],
      ['What was your deployment approach?', 'delivery'],
      ['Describe testing in your projects', 'quality'],
      ['How did you implement authentication?', 'identity'],
      ['Tell us about database experience', 'data'],
      ['Give an example of leadership', 'team'],
      ['How did you improve scalability?', 'storage'],
      ['Describe reliability work', 'storage']
    ];
    let top1 = 0,
      top3 = 0;
    for (const [question, id] of labels) {
      const hits = retrieve(question, knowledgeEntries(s));
      if (hits[0]?.source === 'project:' + id) top1++;
      if (hits.slice(0, 3).some((h) => h.source === 'project:' + id)) top3++;
    }
    console.log(
      JSON.stringify({
        fixture: 'retrieval-labelled-projects',
        questions: labels.length,
        top1: top1 / labels.length,
        recallAt3: top3 / labels.length
      })
    );
    expect(top1).toBe(labels.length);
    expect(top3).toBe(labels.length);
    expect(retrieve('quantum optics', knowledgeEntries(s))).toHaveLength(0);
  });
});
