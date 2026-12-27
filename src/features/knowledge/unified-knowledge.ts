import type { ApplicationContext, StoredAnswer } from '../../core/answers/answer-memory';
import { staleReason } from '../../core/answers/answer-memory';
import { evidenceForSource, sourceFilter } from '../resume/scoped-knowledge';
import {
  resumeIntelligenceEntries,
  retrieveResumeExcerpts,
  type ResumeIntelligenceRecord
} from '../../ai/resume-interpretation';
import type { Evidence } from '../profile/candidate-knowledge';
import type { Source, State } from '../profile/candidate-model';
import type { ApplicationSessionRecord } from '../application/application-session';
import type { ReuseScope } from '../../core/answers/retrieval';

export type KnowledgeItemKind =
  | 'personal'
  | 'location'
  | 'education'
  | 'experience'
  | 'project'
  | 'project-report'
  | 'skill'
  | 'certification'
  | 'achievement'
  | 'link'
  | 'preference'
  | 'resume-text'
  | 'resume-excerpt'
  | 'resume-intelligence'
  | 'approved-answer'
  | 'generated-answer'
  | 'application-history'
  | 'note';

export type VerificationStatus = 'verified' | 'ai-inferred' | 'unreviewed' | 'stale';
export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface UnifiedKnowledgeItem {
  /** Unique stable identifier preserving existing canonical citation IDs where applicable. */
  id: string;
  kind: KnowledgeItemKind;
  /** Primary searchable text representation. */
  text: string;
  /** Optional structured fields for exact lookup without parsing JSON text. */
  structured?: Record<string, string | string[]>;
  /** Source descriptor (e.g. profile:projects.0, resume:<id>, answer-memory:<scope>, history:<id>). */
  source: string;
  /** Original source excerpt where available so AI can reason over raw evidence. */
  sourceExcerpt?: string;
  /** Exact provenance origin. AI inferences are never silently converted to user-verified facts. */
  provenance:
    | Evidence['origin']
    | 'learned-approved'
    | 'user-edited-ai-answer'
    | 'application-history';
  confidence: ConfidenceLevel;
  verificationStatus: VerificationStatus;
  timestamps: {
    createdAt?: string;
    updatedAt?: string;
    expiresAt?: string;
  };
  /** Strict candidate/profile/resume/scope association to prevent cross-profile mixing. */
  profileScope: {
    profileId: string;
    resumeSourceId?: string;
    resumeHash?: string;
    reuseScope?: ReuseScope;
    context?: string;
  };
  /** Question text associated with historical/approved answers. */
  questionText?: string;
  /** Original AI-generated text when distinct from approved value. */
  generatedAnswerText?: string;
  /** Final user-approved text when stored as learned/remembered answer. */
  approvedAnswerText?: string;
  /** Whether the candidate approved this item for direct trusted citation. */
  approved: boolean;
  /** Optional citation references (e.g. repository files for project reports). */
  references?: { path: string; claim: string }[];
  /** Deduplication fingerprint scoped by kind & content (never merges across profiles). */
  dedupeKey: string;
}

export interface UnifiedKnowledgeBase {
  profileId: string;
  resumeSourceId?: string;
  resumeHash?: string;
  version: string;
  items: UnifiedKnowledgeItem[];
  /** Fast lookup map by exact ID. */
  byId: Map<string, UnifiedKnowledgeItem>;
  /** Number of redundant items consolidated during build. */
  dedupedCount: number;
}

export interface BuildKnowledgeOptions {
  profileId?: string;
  source?: Source;
  resumeIntelligence?: ResumeIntelligenceRecord;
  approvedAnswers?: Record<string, StoredAnswer>;
  applicationSessions?: ApplicationSessionRecord[];
  appContext?: ApplicationContext;
  /** Include raw resume document text items (off by default to keep retrieval compact). */
  includeRawDocuments?: boolean;
  /** Optional question used only to supplement short resume excerpts when structured data is sparse. */
  excerptQuery?: string;
  now?: Date;
}

const normKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function deriveProfileId(state: State, explicit?: string): string {
  if (explicit) return explicit;
  const email = state.knowledge?.email?.trim().toLowerCase() || '';
  const name = state.knowledge?.name?.trim().toLowerCase() || '';
  if (email || name) return `profile:${name}|${email}`;
  return 'profile:default';
}

function verificationFromOrigin(
  origin: UnifiedKnowledgeItem['provenance'],
  stale = false
): { verificationStatus: VerificationStatus; confidence: ConfidenceLevel; approved: boolean } {
  if (stale) return { verificationStatus: 'stale', confidence: 'low', approved: false };
  switch (origin) {
    case 'user-provided':
    case 'user-reviewed':
    case 'ai-generated-and-user-approved':
    case 'user-edited-ai-answer':
    case 'learned-approved':
      return { verificationStatus: 'verified', confidence: 'high', approved: true };
    case 'ai-generated':
      return { verificationStatus: 'ai-inferred', confidence: 'medium', approved: false };
    case 'resume-extracted':
      return { verificationStatus: 'unreviewed', confidence: 'medium', approved: false };
    case 'application-history':
      return { verificationStatus: 'unreviewed', confidence: 'low', approved: false };
  }
}

function sectionToKind(section: string, record?: unknown): KnowledgeItemKind {
  switch (section) {
    case 'name':
    case 'firstName':
    case 'middleName':
    case 'lastName':
    case 'email':
    case 'phone':
    case 'whatsapp':
      return 'personal';
    case 'location':
      return 'location';
    case 'education':
      return 'education';
    case 'experience':
      return 'experience';
    case 'projects':
      return 'project';
    case 'skills':
      return 'skill';
    case 'links':
      return 'link';
    case 'preferences':
      return 'preference';
    case 'achievements': {
      const rec = record as Record<string, string> | undefined;
      if (rec?.type && /certif/i.test(rec.type)) return 'certification';
      return 'achievement';
    }
    default:
      return 'note';
  }
}

function recordToStructured(value: unknown): Record<string, string | string[]> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) out[k] = v;
    else if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === 'string' && !!x.trim());
  }
  return Object.keys(out).length ? out : undefined;
}

function sectionProvenance(
  provenanceMap: Record<string, Evidence>,
  section: string,
  path: string
): Evidence | undefined {
  return provenanceMap[path] || provenanceMap[section];
}

function isReviewedPath(provenanceMap: Record<string, Evidence>, section: string, path: string): boolean {
  return !Object.entries(provenanceMap).some(
    ([key, e]) =>
      (key === section || key === path || key.startsWith(path + '.')) &&
      ['resume-extracted', 'ai-generated'].includes(e.origin)
  );
}

/**
 * Builds a single unified, deduplicated, profile-scoped knowledge base across:
 * - Structured candidate profile (personal, location, education, employment, projects, skills, certifications, links, preferences)
 * - Approved project reports
 * - Smart resume AI interpretations (kept strictly as `ai-inferred`)
 * - Source resume excerpts & notes
 * - Previously approved & learned application answers (preserving generated vs edited vs approved)
 * - Confirmed application history metadata
 */
export function buildUnifiedKnowledgeBase(
  state: State,
  options: BuildKnowledgeOptions = {}
): UnifiedKnowledgeBase {
  const now = options.now || new Date();
  const profileId = deriveProfileId(state, options.profileId);
  const activeSource = options.source;
  const resumeSourceId = activeSource?.id;
  const resumeHash = activeSource?.hash || options.appContext?.resumeHash;
  const keep = sourceFilter(state.knowledge, resumeSourceId);

  const items: UnifiedKnowledgeItem[] = [];
  const byId = new Map<string, UnifiedKnowledgeItem>();
  const dedupeSeen = new Map<string, UnifiedKnowledgeItem>();
  let dedupedCount = 0;

  const pushItem = (item: UnifiedKnowledgeItem) => {
    if (!item.text.trim() || item.text === '{}' || item.text === '[]') return;
    if (byId.has(item.id)) return;
    // Deduplicate identical facts within the same profile scope, preferring higher verification/confidence.
    const existing = dedupeSeen.get(item.dedupeKey);
    if (existing && existing.kind === item.kind && existing.profileScope.profileId === item.profileScope.profileId) {
      // Preserve distinct canonical IDs for structured entries (`skills.0`, `education.0`) when callers cite them explicitly,
      // while consolidating duplicate AI-inferred/excerpt/answer entries.
      const isCanonicalVerified = existing.approved && item.approved && !item.id.startsWith('resume-');
      if (!isCanonicalVerified) {
        const rank = (x: UnifiedKnowledgeItem) =>
          (x.verificationStatus === 'verified' ? 3 : x.verificationStatus === 'unreviewed' ? 2 : x.verificationStatus === 'ai-inferred' ? 1 : 0);
        if (rank(item) > rank(existing)) {
          const idx = items.indexOf(existing);
          if (idx >= 0) items[idx] = item;
          byId.delete(existing.id);
          byId.set(item.id, item);
          dedupeSeen.set(item.dedupeKey, item);
        }
        dedupedCount++;
        return;
      }
    }
    items.push(item);
    byId.set(item.id, item);
    if (!dedupeSeen.has(item.dedupeKey)) dedupeSeen.set(item.dedupeKey, item);
  };

  // 1. Structured candidate knowledge
  const k = state.knowledge;
  if (k) {
    for (const [section, value] of Object.entries(k)) {
      if (section === 'provenance' || section === 'legacy') continue;
      if (Array.isArray(value)) {
        value.forEach((entry, i) => {
          const id = `${section}.${i}`;
          if (!keep(id)) return;
          const ev = evidenceForSource(sectionProvenance(k.provenance, section, id), resumeSourceId);
          const reviewedOk = isReviewedPath(k.provenance, section, id);
          const origin: UnifiedKnowledgeItem['provenance'] = ev?.origin
            ? ev.origin
            : reviewedOk
              ? 'user-provided'
              : 'resume-extracted';
          const text = typeof entry === 'string' ? entry : JSON.stringify(entry);
          const meta = verificationFromOrigin(origin);
          // Even if ev says user-provided, if a nested field is unreviewed keep approved=false.
          const approved = meta.approved && reviewedOk;
          const verificationStatus: VerificationStatus = approved
            ? 'verified'
            : origin === 'ai-generated'
              ? 'ai-inferred'
              : 'unreviewed';
          pushItem({
            id,
            kind: sectionToKind(section, entry),
            text,
            structured: recordToStructured(entry),
            source: ev?.sourceId ? `resume:${ev.sourceId}` : `profile:${id}`,
            sourceExcerpt: ev?.excerpt || (typeof entry === 'string' ? entry : undefined),
            provenance: origin,
            confidence: approved ? meta.confidence : 'medium',
            verificationStatus,
            timestamps: { updatedAt: state.updatedAt },
            profileScope: {
              profileId,
              resumeSourceId: ev?.sourceId || resumeSourceId,
              resumeHash
            },
            approved,
            dedupeKey: `${profileId}|${sectionToKind(section, entry)}|${normKey(text)}`
          });
        });
      } else if (section === 'preferences' && value && typeof value === 'object') {
        const sectionEv = k.provenance.preferences;
        for (const [prefKey, prefVal] of Object.entries(value as Record<string, string | string[]>)) {
          const path = `preferences.${prefKey}`;
          if (!keep(path)) continue;
          const vals = (Array.isArray(prefVal) ? prefVal : [prefVal])
            .map((v) => v.trim())
            .filter((v) => v && !/^(?:not decided|not applicable|none|n\/a)$/i.test(v));
          if (!vals.length) continue;
          const ev = k.provenance[path] || sectionEv;
          const origin: UnifiedKnowledgeItem['provenance'] = ev?.origin || 'user-provided';
          const meta = verificationFromOrigin(origin);
          const text = `${prefKey}: ${vals.join(', ')}`;
          pushItem({
            id: path,
            kind: 'preference',
            text,
            structured: { [prefKey]: prefVal },
            source: `profile:${path}`,
            sourceExcerpt: ev?.excerpt || vals.join(', '),
            provenance: origin,
            confidence: meta.confidence,
            verificationStatus: meta.verificationStatus,
            timestamps: { updatedAt: state.updatedAt },
            profileScope: { profileId },
            approved: meta.approved,
            dedupeKey: `${profileId}|preference|${prefKey}|${normKey(vals.join(', '))}`
          });
        }
      } else {
        if (!keep(section)) continue;
        const ev = evidenceForSource(k.provenance[section], resumeSourceId);
        const reviewedOk = isReviewedPath(k.provenance, section, section);
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        if (!text || text === '{}' || text === '[]') continue;
        const origin: UnifiedKnowledgeItem['provenance'] = ev?.origin
          ? ev.origin
          : reviewedOk
            ? 'user-provided'
            : 'resume-extracted';
        const meta = verificationFromOrigin(origin);
        const approved = meta.approved && reviewedOk;
        pushItem({
          id: section,
          kind: sectionToKind(section, value),
          text,
          structured: recordToStructured(value),
          source: ev?.sourceId ? `resume:${ev.sourceId}` : `profile:${section}`,
          sourceExcerpt: ev?.excerpt,
          provenance: origin,
          confidence: approved ? meta.confidence : 'medium',
          verificationStatus: approved ? 'verified' : origin === 'ai-generated' ? 'ai-inferred' : 'unreviewed',
          timestamps: { updatedAt: state.updatedAt },
          profileScope: { profileId, resumeSourceId: ev?.sourceId },
          approved,
          dedupeKey: `${profileId}|${sectionToKind(section, value)}|${normKey(text)}`
        });
      }
    }
  }

  // 2. Approved structured project reports
  for (const project of state.projects) {
    const origin: UnifiedKnowledgeItem['provenance'] = project.origin || 'user-provided';
    for (const [section, value] of Object.entries(project.report)) {
      const id = `report.${project.id}.${section}`;
      if (!keep(id)) continue;
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      if (!text || text === '[]') continue;
      const approved = !!project.approvedAt;
      pushItem({
        id,
        kind: 'project-report',
        text,
        structured: recordToStructured(value),
        source: `project:${project.id}`,
        sourceExcerpt: typeof value === 'string' ? value.slice(0, 500) : undefined,
        provenance: origin,
        confidence: approved ? 'high' : 'medium',
        verificationStatus: approved ? 'verified' : 'unreviewed',
        timestamps: { createdAt: project.approvedAt || undefined, updatedAt: project.approvedAt || undefined },
        profileScope: { profileId, resumeHash },
        approved,
        references: project.report.sources,
        dedupeKey: `${profileId}|project-report|${project.id}|${section}|${normKey(text)}`
      });
    }
  }

  // 3. Smart AI resume intelligence (internal storage, always kept as `ai-inferred`, never auto-verified)
  if (
    options.resumeIntelligence &&
    (!resumeHash || options.resumeIntelligence.hash === resumeHash)
  ) {
    const intel = options.resumeIntelligence;
    for (const entry of resumeIntelligenceEntries(intel)) {
      const kind: KnowledgeItemKind = entry.id.startsWith('resume-intel:skills.')
        ? 'skill'
        : 'resume-intelligence';
      pushItem({
        id: entry.id,
        kind,
        text: entry.text,
        source: entry.source,
        sourceExcerpt: entry.evidence?.excerpt || entry.text,
        provenance: 'ai-generated',
        confidence: 'medium',
        verificationStatus: 'ai-inferred',
        timestamps: { createdAt: intel.createdAt, updatedAt: intel.createdAt },
        profileScope: {
          profileId,
          resumeSourceId: intel.sourceId,
          resumeHash: intel.hash
        },
        approved: false,
        dedupeKey: `${profileId}|${kind}|${normKey(entry.text)}`
      });
    }
  }

  // 4. Optional short resume excerpts for sparse/unstructured sections
  if (options.excerptQuery && activeSource) {
    const existingTexts = items.map((i) => i.text);
    const excerpts = retrieveResumeExcerpts(options.excerptQuery, activeSource, existingTexts, 3);
    for (const ex of excerpts) {
      pushItem({
        id: ex.id,
        kind: 'resume-excerpt',
        text: ex.text,
        source: `resume:${activeSource.id}`,
        sourceExcerpt: ex.text,
        provenance: 'resume-extracted',
        confidence: 'medium',
        verificationStatus: 'unreviewed',
        timestamps: { createdAt: activeSource.importedAt },
        profileScope: {
          profileId,
          resumeSourceId: activeSource.id,
          resumeHash: activeSource.hash
        },
        approved: false,
        dedupeKey: `${profileId}|resume-excerpt|${normKey(ex.text)}`
      });
    }
  }

  // 5. Optional raw document text items (for keyword/semantic search over original resumes)
  if (options.includeRawDocuments) {
    for (const doc of state.documents) {
      if (doc.pendingReview || (resumeSourceId && doc.id !== resumeSourceId)) continue;
      const body = doc.normalizedText || doc.text;
      if (!body.trim()) continue;
      pushItem({
        id: `document.${doc.id}`,
        kind: 'resume-text',
        text: body,
        source: `document:${doc.id}`,
        sourceExcerpt: body.slice(0, 500),
        provenance: 'resume-extracted',
        confidence: 'medium',
        verificationStatus: 'unreviewed',
        timestamps: { createdAt: doc.importedAt },
        profileScope: {
          profileId,
          resumeSourceId: doc.id,
          resumeHash: doc.hash
        },
        approved: false,
        dedupeKey: `${profileId}|document|${doc.hash}`
      });
    }
  }

  // 6. Additional user notes
  if (state.additionalNotes?.trim()) {
    pushItem({
      id: 'notes',
      kind: 'note',
      text: state.additionalNotes.trim(),
      source: 'profile:notes',
      sourceExcerpt: state.additionalNotes.trim().slice(0, 500),
      provenance: 'user-provided',
      confidence: 'high',
      verificationStatus: 'verified',
      timestamps: { updatedAt: state.updatedAt },
      profileScope: { profileId },
      approved: true,
      dedupeKey: `${profileId}|note|${normKey(state.additionalNotes)}`
    });
  }

  // 7. Previously approved & learned application answers (preserving generated vs approved!)
  if (options.approvedAnswers) {
    const orderedKeys = Object.keys(options.approvedAnswers).sort();
    orderedKeys.forEach((storageKey, index) => {
      const a = options.approvedAnswers![storageKey];
      if (!a || !a.value.trim()) return;
      const stale = !!staleReason(a, state);
      const mem = a.memory;
      const expired = !!mem?.expiresAt && (!Number.isFinite(Date.parse(mem.expiresAt)) || Date.parse(mem.expiresAt) <= now.getTime());
      const provenance: UnifiedKnowledgeItem['provenance'] =
        mem?.learnedProvenance ||
        (mem?.origin === 'learned-approved' ? 'learned-approved' : 'user-provided');
      const isStale = stale || expired || !mem?.approvedAt;
      const meta = verificationFromOrigin(provenance, isStale);
      pushItem({
        id: `approved-answer:${index}`,
        kind: 'approved-answer',
        text: `${a.question}\n${a.value}`,
        structured: {
          question: a.question,
          answer: a.value,
          ...(mem?.generatedAnswer ? { generatedAnswer: mem.generatedAnswer } : {}),
          ...(mem?.applicationContext?.company ? { company: mem.applicationContext.company } : {}),
          ...(mem?.applicationContext?.role ? { role: mem.applicationContext.role } : {})
        },
        source: `answer-memory:${mem?.reuseScope || 'legacy'}`,
        sourceExcerpt: a.value.slice(0, 500),
        provenance,
        confidence: meta.confidence,
        verificationStatus: meta.verificationStatus,
        timestamps: {
          createdAt: a.savedAt,
          updatedAt: mem?.approvedAt || a.savedAt,
          expiresAt: mem?.expiresAt
        },
        profileScope: {
          profileId,
          resumeHash: mem?.resumeHash,
          reuseScope: mem?.reuseScope || 'application',
          context: mem?.context
        },
        questionText: a.question,
        generatedAnswerText: mem?.generatedAnswer,
        approvedAnswerText: a.value,
        approved: meta.approved,
        dedupeKey: `${profileId}|approved-answer|${mem?.reuseScope || 'legacy'}|${mem?.context || ''}|${normKey(a.question)}|${normKey(a.value)}`
      });
    });
  }

  // 8. Confirmed application history metadata (never treats unsubmitted drafts as trusted facts)
  if (options.applicationSessions?.length) {
    for (const session of options.applicationSessions.slice(0, 20)) {
      if (session.submissionState !== 'submitted') continue;
      const summary = [session.role || session.title, session.company].filter(Boolean).join(' at ');
      if (!summary) continue;
      pushItem({
        id: `history:${session.id}`,
        kind: 'application-history',
        text: `Submitted application: ${summary}`,
        structured: {
          company: session.company,
          role: session.role || session.title,
          submittedAt: session.updatedAt
        },
        source: `history:${session.id}`,
        provenance: 'application-history',
        confidence: 'medium',
        verificationStatus: 'unreviewed',
        timestamps: { createdAt: session.startedAt, updatedAt: session.updatedAt },
        profileScope: { profileId },
        approved: false,
        dedupeKey: `${profileId}|history|${session.id}`
      });
    }
  }

  const version = `${profileId}:${resumeHash || 'none'}:${items.length}:${state.updatedAt || ''}:${options.resumeIntelligence?.createdAt || ''}:${Object.keys(options.approvedAnswers || {}).length}`;
  return { profileId, resumeSourceId, resumeHash, version, items, byId, dedupedCount };
}
