import { answerBudget } from './deliverable';
import type { AiRequest, BatchAiResponse, AiResult } from './answer-assistance';

// Split before crossing the worker's serialized input or output budget. Only
// fully equivalent inputs can share generation, never just matching labels.
export async function runPageBatches(
  requests: AiRequest[],
  send: (chunk: AiRequest[]) => Promise<BatchAiResponse>,
  budget?: { maxQuestions?: number; maxChars?: number; maxOutputTokens?: number }
) {
  const maxQuestions = Math.max(1, Math.min(30, budget?.maxQuestions ?? 30, Math.floor((budget?.maxOutputTokens ?? 21000) / 700)));
  const maxChars = Math.max(4000, Math.min(120000, budget?.maxChars ?? 120000));
  const representatives = new Map<string, AiRequest>();
  const ids = requests.map((r) => {
    const signature = JSON.stringify({ ...r, question: { ...r.question, id: undefined } });
    if (!representatives.has(signature)) representatives.set(signature, r);
    return representatives.get(signature)!.question.id;
  });
  const chunks: AiRequest[][] = [];
  let size = 2, tokens = 0;
  for (const request of representatives.values()) {
    const bytes = JSON.stringify(request).length + 1;
    if (!chunks.length || chunks.at(-1)!.length >= maxQuestions || size + bytes > maxChars ||
        tokens + answerBudget(request.question) > (budget?.maxOutputTokens ?? 21000)) {
      chunks.push([]);
      size = 2;
      tokens = 0;
    }
    chunks.at(-1)!.push(request);
    size += bytes;
    tokens += answerBudget(request.question);
  }
  if (chunks.length === 1 && representatives.size === requests.length) return send(requests);
  const byId = new Map<string, AiResult>();
  const merged: BatchAiResponse = {
    calls: 0,
    cacheHits: 0,
    usage: { inputTokens: 0, outputTokens: 0, latencyMs: 0 },
    results: []
  };
  for (const chunk of chunks) {
    let part: BatchAiResponse;
    try {
      part = await send(chunk);
    } catch (error) {
      if (error instanceof Error && /provider changed/i.test(error.message)) throw error;
      const reason = error instanceof Error ? error.message.slice(0, 200) : 'Provider request failed.';
      merged.partialFailure = reason;
      for (const request of chunk) byId.set(request.question.id, {
        questionId: request.question.id, proposedAnswer: '', validationError: reason
      });
      if (/quota|limit reached|credential|consent|disabled|unlock/i.test(reason)) break;
      continue;
    }
    merged.calls += part.calls;
    merged.cacheHits += part.cacheHits;
    for (const key of ['inputTokens', 'outputTokens', 'latencyMs'] as const)
      merged.usage[key] += part.usage[key];
    if (part.resumeIntelligenceSaved) merged.resumeIntelligenceSaved = true;
    if (part.resumeIntelligenceWarning) merged.resumeIntelligenceWarning = part.resumeIntelligenceWarning;
    if (part.supplementalEvidence)
      merged.supplementalEvidence = { ...merged.supplementalEvidence, ...part.supplementalEvidence };
    for (const result of part.results) byId.set(result.questionId, result);
  }
  merged.results = requests.map((r, i) => {
    const id = ids[i];
    if (merged.supplementalEvidence?.[id])
      merged.supplementalEvidence[r.question.id] = merged.supplementalEvidence[id];
    return { ...(byId.get(id) || { proposedAnswer: '' as const, validationError: 'Generation deferred. Retry when the provider is available.' }), questionId: r.question.id };
  });
  return merged;
}
