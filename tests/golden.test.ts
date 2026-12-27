import { it, expect, vi, afterEach } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { app, candidateA, field, missing, pages, response } from './candidate-a';
import { prepareAiRequest, requestAiBatch, clearAiCache, type AiRequest } from '../src/ai/answer-assistance';
import { modelContextBudget } from '../src/ai/types';
import { assistBatch } from '../src/ai/orchestrator';
import { isFitQuestion } from '../src/ai/answer-context';
import type { FillPlanItem } from '../src/core/answers/answer-resolver';

afterEach(() => {
  vi.unstubAllGlobals();
  clearAiCache();
});

it('GATE-04 / OPT-01,18,21,22,23 · CANDIDATE_A v1 production pipeline with scripted Responses API', async () => {
  const state = candidateA();
  const encoder = process.env.AP_MEASURE
    ? (await import('js-tiktoken')).getEncoding('o200k_base')
    : undefined;
  const estimate = (s: string) => encoder?.encode(s).length;
  const latencies: number[] = [];
  const measurements: unknown[] = [];
  const outcomes: unknown[] = [];
  const storage: Record<string, unknown> = {
    applypilotSettings: { aiEnabled: true, pageAiConsent: true, maxAiRequestsPerApplication: 6 },
    applypilotAiSession: {
      provider: 'openai',
      model: 'mock-v1',
      key: 'synthetic',
      sessionOnly: true,
      revision: 'v1'
    }
  };
  const area = { get: async () => storage, set: async (v: object) => Object.assign(storage, v) };
  vi.stubGlobal('chrome', {
    storage: { local: area, session: area },
    runtime: {
      sendMessage: async ({ type, body }: any) => ({
        ok: true,
        data: type.endsWith(':status')
          ? { configured: true, unlocked: true, revision: 'v1' }
          : await assistBatch(body)
      })
    }
  });
  let instructions = '';
  const failures: string[] = [];
  for (const [n, examples] of pages.entries()) {
    const start = performance.now();
    const wires: { input: string; output: string; questions: number }[] = [];
    const options = { budget: modelContextBudget('openai', 'mock-v1') };
    const requests: AiRequest[] = [];
    for (const [i, [id, text, answer, , hint]] of examples.entries()) {
      const q = {
        ...field(text, 'q' + i),
        instructions: hint || '',
        limits:
          id === 'AQ-07'
            ? { charLimit: 250 }
            : id === 'AQ-06'
              ? { wordLimit: 200 }
              : id === 'SQ-08'
                ? { wordLimit: 35 }
                : {}
      };
      const prepared = prepareAiRequest(
        q,
        missing as FillPlanItem,
        state,
        { ...app, session: 'page' + n },
        {},
        /^(SQ-05|AQ-03|AQ-04)$/.test(id) ? 'Video storage engineering role' : ''
      );
      if (prepared.request && !('localOnly' in prepared && prepared.localOnly))
        requests.push(prepared.request);
      else if (answer) failures.push(id + ' omitted: ' + prepared.reason);
    }
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      instructions = body.instructions;
      const input = JSON.parse(body.input);
      const output = JSON.stringify({
        results: input.questions
          .map(({ question: { id } }: any) => {
            const [, , value, ids] = examples[Number(id.slice(1))];
            return response(id, value, ids);
          })
          .reverse()
      });
      wires.push({
        questions: input.questions.length,
        input: instructions + body.input + JSON.stringify(body.text.format.schema),
        output
      });
      return Response.json({
        status: 'completed',
        output: [{ content: [{ type: 'output_text', text: output }] }]
      });
    });
    const batch = requests.length ? await requestAiBatch(requests, undefined, false, undefined, options) : undefined;
    latencies.push(Number((performance.now() - start).toFixed(2)));
    expect(wires.length).toBe(batch?.calls || 0);
    for (const wire of wires)
      measurements.push({
        page: n,
        questions: wire.questions,
        input: estimate(wire.input),
        output: estimate(wire.output)
      });
    for (const [i, [id, text, answer, ids]] of examples.entries()) {
      const index = requests.findIndex((r) => r.question.id === 'q' + i);
      const req = requests[index];
      const result = batch?.results[index];
      const actual = result?.proposedAnswer || '';
      const error = result && 'validationError' in result ? result.validationError : '';
      const issues: string[] = [];
      if (actual !== answer) issues.push(error || 'changed answer');
      if (answer && req?.question.text !== text) issues.push('question lost');
      if (answer && !ids.length && (!req?.question.general || req.evidence.length || req.jobRequirements))
        issues.push('general scope');
      if (answer && ids.some((k) => !req?.evidence.some((e) => e.id === k))) issues.push('missing evidence');
      if (!answer && req) issues.push('unnecessary generation');
      if (['SQ-01', 'SQ-05', 'SQ-06', 'AQ-03', 'AQ-04'].includes(id) && !isFitQuestion(text))
        issues.push('fit intent');
      if (['SQ-05', 'AQ-03', 'AQ-04'].includes(id) && !req?.jobRequirements) issues.push('role missing');
      if (id === 'AQ-06' && (actual.split(/\s+/).length < 150 || actual.split(/\s+/).length > 200))
        issues.push('word count');
      if (id === 'AQ-07' && actual.length > 250) issues.push('character count');
      if (issues.length) failures.push(id + ' ' + text.slice(0, 36) + ' ' + issues.join(', '));
      outcomes.push({ id, question: text, answerable: !!answer, exact: actual === answer, issues });
    }
    if (requests.length) {
      const posts = wires.length;
      expect((await requestAiBatch(requests, undefined, false, undefined, options)).calls).toBe(0);
      expect(wires).toHaveLength(posts);
    }
  }
  if (process.env.AP_MEASURE) {
    mkdirSync('benchmark-results', { recursive: true });
    writeFileSync(
      'benchmark-results/golden.json',
      JSON.stringify(
        {
          fixture: 'CANDIDATE_A v1',
          encoding: 'o200k_base',
          measurements,
          latencies,
          instructions,
          outcomes
        },
        null,
        2
      )
    );
  }
  expect(failures).toEqual([]);
});
