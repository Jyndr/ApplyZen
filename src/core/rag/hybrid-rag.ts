import type { ApplicationContext } from '../answers/answer-memory';
import { questionMeaning, sameResume, scopeContext } from '../answers/answer-memory';
import type {
  UnifiedKnowledgeBase,
  UnifiedKnowledgeItem
} from '../../features/knowledge/unified-knowledge';
import {
  bm25Score,
  buildOrGetVectorIndex,
  cosineSimilarity,
  embedText,
  tokenizeText
} from './local-embeddings';
import { DIRECT_PII_RE, HARD_SENSITIVE_RE, RESTRICTED_PERSONAL_RE, sanitizeUntrustedPageText } from '../../ai/security';
import { knownTechnologies, technicalTopics } from '../../ai/technical-evidence';
import { evidenceValues, focusedText, isFitQuestion, withoutLinks } from '../../ai/answer-context';

export type RetrievalChannel = 'structured' | 'keyword' | 'semantic';

export interface HybridRetrievalHit {
  item: UnifiedKnowledgeItem;
  structuredScore: number;
  keywordScore: number;
  semanticScore: number;
  qualityBoost: number;
  recencyBoost: number;
  totalScore: number;
  matchedBy: RetrievalChannel[];
  /** Compact excerpt safe to send in model context. */
  excerpt: string;
}

export interface HybridRetrievalDiagnostics {
  totalCandidates: number;
  eligibleAfterScopeFilter: number;
  excludedForeignOrStale: number;
  structuredHits: number;
  keywordHits: number;
  semanticHits: number;
  dedupedCount: number;
  embeddingCacheHit: boolean;
  returnedCount: number;
  contextChars: number;
}

export interface HybridRetrievalOptions {
  /** Optional job/company context used to boost relevant project/skill evidence. */
  jobContext?: string;
  /** Current application scope for enforcing company/role/resume isolation. */
  appContext?: ApplicationContext;
  /** Target profile ID — items belonging to any other profile are strictly excluded. */
  profileId?: string;
  /** Maximum number of assembled evidence items returned. */
  maxItems?: number;
  /** Maximum total character budget for assembled context. */
  maxContextChars?: number;
  /** Per-item character cap. */
  maxItemChars?: number;
  /** Preserve URLs inside evidence text (only true when the question asks for links). */
  includeLinks?: boolean;
  /** Include unverified AI-inferred resume intelligence entries (default true for AI-first reasoning). */
  includeAiInferred?: boolean;
  /** Include unreviewed resume-extracted profile entries (default false so unreviewed claims never leak). */
  includeUnreviewed?: boolean;
  /** Exclude direct personal PII items (`personal` kind) from external AI retrieval context. */
  excludePersonalPii?: boolean;
  /** Optional section restriction (e.g. only `project`/`project-report`/`resume-intelligence` for project questions). */
  allowedKinds?: UnifiedKnowledgeItem['kind'][];
  /** Minimum semantic similarity threshold to count as a semantic hit. */
  minSemanticScore?: number;
  now?: Date;
}

export interface HybridRetrievalResult {
  hits: HybridRetrievalHit[];
  approvedAnswers: HybridRetrievalHit[];
  /** Deduplicated compact context block ready for LLM generation. */
  compactContext: Array<{
    id: string;
    text: string;
    verificationStatus: UnifiedKnowledgeItem['verificationStatus'];
    provenance: UnifiedKnowledgeItem['provenance'];
    matchedBy: RetrievalChannel[];
  }>;
  diagnostics: HybridRetrievalDiagnostics;
}

const RESTRICTED_COMPANY_RE = /\b(company|organization|join us|work here|our mission)\b/i;
const RESTRICTED_ROLE_RE = /\b(this role|this position|this job)\b/i;

function itemEligibleForContext(
  item: UnifiedKnowledgeItem,
  targetProfileId: string,
  opts: HybridRetrievalOptions,
  now: Date
): boolean {
  // 1. Strict profile isolation — never mix unrelated candidate profiles.
  if (item.profileScope.profileId !== targetProfileId) return false;
  // 2. Skip stale or expired entries.
  if (item.verificationStatus === 'stale') return false;
  if (
    item.timestamps.expiresAt &&
    (!Number.isFinite(Date.parse(item.timestamps.expiresAt)) ||
      Date.parse(item.timestamps.expiresAt) <= now.getTime())
  )
    return false;
  // 3. Respect opt-out for AI-inferred, unreviewed, or PII entries.
  if (opts.includeAiInferred === false && item.verificationStatus === 'ai-inferred') return false;
  if (opts.includeUnreviewed === false && item.verificationStatus === 'unreviewed') return false;
  if (opts.excludePersonalPii && item.kind === 'personal') return false;
  if (opts.excludePersonalPii && item.kind === 'approved-answer' &&
      (DIRECT_PII_RE.test(item.questionText || '') || HARD_SENSITIVE_RE.test(item.questionText || '') ||
       RESTRICTED_PERSONAL_RE.test(item.questionText || '') ||
       /^(?:name|address|contact number)$/i.test(item.questionText || ''))) return false;
  // 4. Optional kind filter.
  if (opts.allowedKinds?.length && !opts.allowedKinds.includes(item.kind)) return false;
  // 5. Strict resume/company/role scope isolation on learned/approved answers.
  if (item.kind === 'approved-answer' && opts.appContext) {
    const scope = item.profileScope.reuseScope || 'application';
    const memoryStub = {
      version: 2 as const,
      resumeHash: item.profileScope.resumeHash,
      reuseScope: scope,
      context: item.profileScope.context || '',
      approvedAt: item.timestamps.updatedAt || '',
      sources: {},
      snapshot: ''
    };
    if (!sameResume(memoryStub, opts.appContext)) return false;
    const expected = scopeContext(scope, opts.appContext);
    if (scope !== 'project' && (!expected || item.profileScope.context !== expected)) return false;
  }
  return true;
}

function structuredMatchScore(question: string, item: UnifiedKnowledgeItem, app?: ApplicationContext): number {
  const q = question.toLowerCase();
  const qMeaning = questionMeaning(question);

  if (item.kind === 'approved-answer' && item.questionText) {
    if (questionMeaning(item.questionText) === qMeaning) return 6.0;
    if (
      RESTRICTED_COMPANY_RE.test(question) &&
      item.profileScope.reuseScope === 'company' &&
      app?.company &&
      item.profileScope.context === app.company.trim().toLowerCase()
    )
      return 3.0;
    if (
      RESTRICTED_ROLE_RE.test(question) &&
      item.profileScope.reuseScope === 'role' &&
      app?.role &&
      item.profileScope.context === app.role.trim().toLowerCase()
    )
      return 2.5;
  }

  if (
    isFitQuestion(question) ||
    /\b(?:about yourself|introduce yourself|tell us about your background|relevant background|summary of your background)\b/.test(q)
  ) {
    if (item.kind === 'project' || item.kind === 'experience') return 4.6;
    if (item.kind === 'project-report') return 4.4;
    if (item.kind === 'certification' || item.kind === 'achievement') return 3.6;
    if (item.kind === 'education') return 3.2;
    if (item.kind === 'skill') return 2.4;
  }
  if (
    item.kind === 'education' &&
    /\b(?:education|academic|degree|university|college|institution|graduation|graduat|gpa|cgpa|major|specialization|branch|b\.?tech|m\.?tech|bachelor|master)\b/.test(q)
  )
    return 4.5;
  if (
    item.kind === 'experience' &&
    /\b(?:experience|employment|employed|work(?:ed|ing)?|intern(?:ship|ed)?|employer|company|role|title|job|career)\b/.test(q)
  )
    return 4.5;
  if (
    (item.kind === 'project' || item.kind === 'project-report') &&
    /\b(?:project|built|build|architect|system|repository|github|demo|challenge|technical|latest|backend|frontend|scalable|api|database)\b/.test(q)
  )
    return 4.0;
  if (item.kind === 'skill') {
    const cleanSkill = item.text.trim().toLowerCase();
    if (cleanSkill) {
      const escaped = cleanSkill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(?:^|[^\\p{L}\\p{N}+#])${escaped}(?![\\p{L}\\p{N}+#])`, 'iu').test(question))
        return 5.5;
    }
    if (/\b(?:skill|stack|technolog|tool|language|framework|proficienc|know|familiar)\b/.test(q))
      return 3.2;
  }
  if (
    item.kind === 'certification' &&
    /\b(?:certif|license|credential)\b/.test(q)
  )
    return 4.5;
  if (
    item.kind === 'achievement' &&
    /\b(?:achiev|award|hackathon|competition|contest|rank|prize|honor|honour)\b/.test(q)
  )
    return 4.0;
  if (
    item.kind === 'link' &&
    /\b(?:linkedin|github|portfolio|website|profile|link|url|coding profile|leetcode)\b/.test(q)
  )
    return 4.5;
  if (item.kind === 'location') {
    if (/\b(?:city|state|province|country|location|where|based|reside|postal|zip|pin)\b/.test(q)) return 4.2;
  }
  if (item.kind === 'preference') {
    const prefKey = item.id.split('.')[1] || '';
    if (
      /workMode|employment|workingHours|internshipDuration/.test(prefKey) &&
      /\b(?:work\s+(?:mode|type|arrangement|setting)|remote|hybrid|on[- ]?site|onsite|full[- ]?time|part[- ]?time|internship|duration|hours)\b/.test(q)
    )
      return 5.0;
    if (prefKey === 'relocation' && /\brelocat|move\b/.test(q)) return 5.0;
    if (
      /noticePeriod|startDate/.test(prefKey) &&
      /\b(?:notice|availab|start|join|begin|onboard)\b/.test(q)
    )
      return 5.0;
    if (prefKey === 'locations' && /\blocation|city|where\b/.test(q)) return 4.0;
    if (
      /compensation|currency|paymentPeriod/.test(prefKey) &&
      /\b(?:salary|compensation|ctc|lpa|pay)\b/.test(q)
    )
      return 4.5;
  }
  return 0;
}

function qualityBoostFor(item: UnifiedKnowledgeItem): number {
  let boost = 0;
  if (item.verificationStatus === 'verified') boost += 1.4;
  else if (item.verificationStatus === 'unreviewed') boost += 0.5;
  else if (item.verificationStatus === 'ai-inferred') boost += 0.35;

  if (item.provenance === 'learned-approved' || item.provenance === 'user-edited-ai-answer') boost += 0.5;
  if (item.kind === 'project-report') boost += 0.7;
  // Descriptive records (projects, employment, detailed reports) carry richer reasoning context
  // than single-word skill tags, so prevent isolated skill tags from crowding them out.
  if (
    (item.kind === 'project' || item.kind === 'experience' || item.kind === 'resume-intelligence') &&
    item.text.length >= 35
  ) {
    boost += 0.9;
  }
  if (item.sourceExcerpt) boost += 0.15;
  return boost;
}

function recencyBoostFor(item: UnifiedKnowledgeItem, now: Date): number {
  const iso = item.timestamps.updatedAt || item.timestamps.createdAt;
  if (!iso) return 0;
  const ageDays = (now.getTime() - Date.parse(iso)) / 86400000;
  if (!Number.isFinite(ageDays) || ageDays < 0) return 0;
  if (ageDays <= 30) return 0.5;
  if (ageDays <= 90) return 0.3;
  if (ageDays <= 365) return 0.1;
  return 0;
}

const normContent = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function formatCompactExcerpt(
  item: UnifiedKnowledgeItem,
  maxChars: number,
  includeLinks: boolean,
  question: string
): string {
  const raw = item.kind === 'approved-answer' && item.approvedAnswerText ? item.approvedAnswerText : item.text;
  // Preserve valid structured records. Slicing JSON used to destroy the final contribution
  // and prevented the claim validator from recognizing any facts in the row.
  if (raw.startsWith('{') && (item.kind === 'experience' || item.kind === 'project')) {
    const focused = focusedText(item, question);
    if (!focused) return '';
    const row = JSON.parse(focused) as Record<string, string>;
    const compact: Record<string, string> = {};
    for (const key of ['name','role','company','personalContributions','responsibilities','technologies',...Object.keys(row)]) {
      if (!row[key] || compact[key]) continue;
      const text = sanitizeUntrustedPageText(includeLinks ? row[key] : withoutLinks(row[key]));
      const left = maxChars - JSON.stringify(compact).length - key.length - 7;
      if (left < 16 || !text) continue;
      compact[key] = text.length > left ? text.slice(0, left - 1) + '…' : text;
      if (JSON.stringify(compact).length > maxChars) delete compact[key];
    }
    return Object.keys(compact).length ? JSON.stringify(compact) : '';
  }
  const sanitized = sanitizeUntrustedPageText(includeLinks ? raw : withoutLinks(raw));
  if (sanitized.length <= maxChars) return sanitized;
  return sanitized.slice(0, Math.max(0, maxChars - 1)).trimEnd() + '…';
}

/**
 * 5-stage local-first Hybrid RAG retrieval pipeline:
 *   A. Structured retrieval (exact profile fields, education, employment, preferences, exact approved answers)
 *   B. Keyword retrieval (BM25 over resume, projects, skills, experience, reports, approved answers)
 *   C. Semantic retrieval (local dense vector cosine similarity with concept clusters & char n-grams)
 *   D. Ranking & strict filtering (relevance, evidence quality, verification status, recency, profile/resume/scope isolation)
 *   E. Compact deduplicated context assembly respecting character/token budgets
 */
export function retrieveHybrid(
  question: string,
  kb: UnifiedKnowledgeBase,
  opts: HybridRetrievalOptions = {}
): HybridRetrievalResult {
  const now = opts.now || new Date();
  const targetProfileId = opts.profileId || kb.profileId;
  const maxItems = opts.maxItems ?? 6;
  const maxContextChars = opts.maxContextChars ?? 4200;
  const maxItemChars = opts.maxItemChars ?? 1200;
  const includeLinks = opts.includeLinks === true;
  const minSemantic = opts.minSemanticScore ?? 0.30;

  const eligible = kb.items.filter((item) => itemEligibleForContext(item, targetProfileId, opts, now) &&
    (item.profileScope.reuseScope !== 'project' ||
      (!!item.profileScope.context && questionMeaning(question).includes(item.profileScope.context) &&
        questionMeaning(question) === questionMeaning(item.questionText || ''))));
  const excludedForeignOrStale = kb.items.length - eligible.length;

  const indexDocs = eligible.map((item) => ({
    id: item.id,
    text: `${item.id.replace(/[.:_-]/g, ' ')} ${item.questionText || ''} ${evidenceValues(item.text)}`
  }));
  const cacheKey = `${kb.version}|${targetProfileId}|${opts.appContext?.company || ''}|${opts.appContext?.role || ''}|${opts.excludePersonalPii ? 'nopii' : 'all'}|${opts.includeAiInferred === false ? 'noai' : 'ai'}|${opts.includeUnreviewed === false ? 'norev' : 'rev'}|${(opts.allowedKinds || []).join(',')}`;
  const { index, cacheHit } = buildOrGetVectorIndex(cacheKey, indexDocs);

  const combinedQuery = [question, opts.jobContext || ''].filter(Boolean).join(' ');
  const queryTokens = tokenizeText(question);
  const jobTokens = opts.jobContext ? tokenizeText(opts.jobContext) : [];
  const queryVec = embedText(combinedQuery, index.idf);

  let structuredHits = 0;
  let keywordHits = 0;
  let semanticHits = 0;

  // Generic fit scores alone do not make a skill relevant to a specific role.
  // Score report sections together for relevance, but cite each section separately.
  const reports = new Map<string, string>();
  for (const item of eligible) if (item.kind === 'project-report' && !item.id.endsWith('.sources'))
    reports.set(item.source, (reports.get(item.source) || '') + ' ' + evidenceValues(item.text));
  const domains = (text: string) => [
    ...technicalTopics(text, true),
    ...(/\b(?:redis|kafka|postgresql|sql|database|quorum|replication|mongodb)\b/i.test(text) ? ['backend'] : []),
    ...(/\b(?:distributed|fault tolerance|node failures?|replication|quorum|recovery)\b/i.test(text) ? ['distributed'] : []),
    ...knownTechnologies(text),
    ...(/\b(?:cms|content[- ]management|wordpress|drupal|joomla|contentful)\b/i.test(text) ? ['cms'] : [])
  ];
  const targets = new Set(domains(combinedQuery));
  const fit = isFitQuestion(question);
  const specific = targets.size > 0 && (fit || /\b(?:projects?|skills?|technologies|frameworks?)\b/i.test(question));
  const scored: HybridRetrievalHit[] = [];
  for (const item of eligible) {
    if (item.kind === 'project-report' && /\.(?:sources|repository)$/.test(item.id) && !includeLinks) continue;
    const body = reports.get(item.source) || evidenceValues(item.text);
    const related = targets.size && domains(body).some(t => targets.has(t));
    if (specific && !related && (item.kind === 'skill' || item.kind === 'achievement' ||
        item.kind === 'certification' || (fit && ['project', 'project-report', 'experience'].includes(item.kind)))) continue;
    if (item.kind === 'approved-answer' && questionMeaning(question) !== questionMeaning(item.questionText || '') &&
        !related && !queryTokens.some(t => t.length >= 4 && tokenizeText(item.questionText || '').includes(t))) continue;
    // Stage A: Structured retrieval
    const structuredScore = structuredMatchScore(question, item, opts.appContext);
    // Stage B: Keyword BM25 retrieval (question weighted higher than job description)
    const qBm25 = bm25Score(queryTokens, item.id, index);
    const jBm25 = jobTokens.length ? Math.min(2.5, bm25Score(jobTokens, item.id, index) * 0.4) : 0;
    const keywordScore = qBm25 + jBm25;
    // Stage C: Local semantic cosine similarity
    const docVec = index.vectors.get(item.id);
    const semanticScore = docVec ? cosineSimilarity(queryVec, docVec) : 0;

    const matchedBy: RetrievalChannel[] = [];
    if (structuredScore > 0) {
      matchedBy.push('structured');
      structuredHits++;
    }
    if (qBm25 >= 0.35 || jBm25 >= 0.45) {
      matchedBy.push('keyword');
      keywordHits++;
    }
    if (semanticScore >= minSemantic) {
      matchedBy.push('semantic');
      semanticHits++;
    }

    if (!matchedBy.length) continue;

    // Stage D: Multi-factor ranking (never letting pure recency override irrelevance)
    const personal = /\.personalContributions$/.test(item.id) || /"personalContributions"\s*:\s*"[^"]+/.test(item.text);
    const qualityBoost = qualityBoostFor(item) + (related ? 2 : 0) +
      (personal && (fit || /\b(?:personally|contributions?|built|implemented|your role)\b/i.test(question)) ? 2.5 : 0);
    const recencyBoost = item.kind === 'approved-answer' || item.kind === 'experience' ? recencyBoostFor(item, now) : 0;
    const totalScore =
      structuredScore * 1.1 +
      Math.min(8, keywordScore) * 0.9 +
      semanticScore * 4.5 +
      qualityBoost +
      recencyBoost;

    scored.push({
      item,
      structuredScore,
      keywordScore,
      semanticScore,
      qualityBoost,
      recencyBoost,
      totalScore,
      matchedBy,
      excerpt: formatCompactExcerpt(item, maxItemChars, includeLinks, question)
    });
  }

  scored.sort(
    (a, b) =>
      b.totalScore - a.totalScore ||
      Number(b.item.approved) - Number(a.item.approved) ||
      a.item.id.localeCompare(b.item.id)
  );

  // Stage E: Deduplicate near-identical evidence & assemble compact context under budget
  const seenNorms: string[] = [];
  const hits: HybridRetrievalHit[] = [];
  const approvedAnswers: HybridRetrievalHit[] = [];
  let dedupedCount = 0;
  let contextChars = 0;

  for (const hit of scored) {
    if (!hit.excerpt) continue;
    const norm = normContent(hit.excerpt);
    const isDup =
      !norm ||
      seenNorms.some(
        (prev) =>
          prev === norm ||
          (norm.length > 36 && prev.includes(norm)) ||
          (prev.length > 36 && norm.includes(prev))
      );
    if (isDup) {
      dedupedCount++;
      continue;
    }

    if (hit.item.kind === 'approved-answer') {
      if (approvedAnswers.length < 2 && hit.matchedBy.some((m) => m === 'structured' || m === 'semantic' || hit.keywordScore >= 1.2)) {
        approvedAnswers.push(hit);
        seenNorms.push(norm);
      }
      continue;
    }

    if (hits.length >= maxItems) continue;
    if (contextChars + hit.excerpt.length > maxContextChars && hits.length > 0) continue;
    hits.push(hit);
    seenNorms.push(norm);
    contextChars += hit.excerpt.length;
  }

  const compactContext = [...hits, ...approvedAnswers].slice(0, maxItems + 2).map((h) => ({
    id: h.item.id,
    text: h.excerpt,
    verificationStatus: h.item.verificationStatus,
    provenance: h.item.provenance,
    matchedBy: h.matchedBy
  }));

  return {
    hits,
    approvedAnswers,
    compactContext,
    diagnostics: {
      totalCandidates: kb.items.length,
      eligibleAfterScopeFilter: eligible.length,
      excludedForeignOrStale,
      structuredHits,
      keywordHits,
      semanticHits,
      dedupedCount,
      embeddingCacheHit: cacheHit,
      returnedCount: compactContext.length,
      contextChars
    }
  };
}
