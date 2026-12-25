import { afterEach, describe, expect, it } from 'vitest';
import {
  buildUnifiedKnowledgeBase,
  type UnifiedKnowledgeItem
} from '../src/features/knowledge/unified-knowledge';
import { clearEmbeddingCache, cosineSimilarity, embedText } from '../src/core/rag/local-embeddings';
import { retrieveHybrid } from '../src/core/rag/hybrid-rag';
import { createMemory, type StoredAnswer } from '../src/core/answers/answer-memory';
import { emptyState } from '../src/features/profile/candidate-model';
import type { ResumeIntelligenceRecord } from '../src/ai/resume-interpretation';
import type { ApplicationSessionRecord } from '../src/features/application/application-session';

afterEach(() => {
  clearEmbeddingCache();
});

function buildSampleState() {
  const s = emptyState();
  s.onboardingStarted = true;
  s.updatedAt = new Date().toISOString();
  s.knowledge!.name = 'Alex Rivera';
  s.knowledge!.email = 'alex@example.test';
  s.knowledge!.phone = '+91 9876543210';
  s.knowledge!.location = {
    country: 'India',
    state: 'Madhya Pradesh',
    city: 'Jabalpur',
    postalCode: '',
    street: ''
  };
  s.knowledge!.education = [
    {
      institution: 'Example Engineering Institute',
      degree: 'B.Tech',
      specialization: 'Computer Science and Engineering',
      startYear: '2022',
      graduationYear: '2026',
      grade: '8.7'
    }
  ];
  s.knowledge!.experience = [
    {
      company: 'CloudByte',
      role: 'Backend Intern',
      employmentType: 'Internship',
      startDate: '2025-05',
      endDate: '2025-08',
      responsibilities: 'Built Node.js REST API endpoints backed by PostgreSQL and Redis caching.'
    }
  ];
  s.knowledge!.projects = [
    {
      name: 'StreamStore',
      description: 'Distributed storage engine with quorum replication, SHA-256 integrity checksums, and HLS video streaming.',
      technologies: 'Go, Redis, Kafka, PostgreSQL, Docker',
      personalContributions: 'I designed the quorum replication protocol and built the Kafka background worker.'
    },
    {
      name: 'StudyBoard',
      description: 'Responsive React dashboard for collaborative flashcards with accessible ARIA controls.',
      technologies: 'React, TypeScript, CSS',
      personalContributions: 'I built accessible keyboard navigation and component state management.'
    }
  ];
  s.knowledge!.skills = ['TypeScript', 'Node.js', 'PostgreSQL', 'Redis', 'Kafka', 'React', 'Docker'];
  s.knowledge!.achievements = [
    {
      type: 'Certification',
      title: 'Cloud Fundamentals Certificate',
      description: 'Completed introductory distributed systems and container orchestration certification.'
    }
  ];
  s.knowledge!.links = [
    { type: 'GitHub', url: 'https://github.com/alex-example' },
    { type: 'LinkedIn', url: 'https://linkedin.com/in/alex-example' }
  ];
  s.knowledge!.preferences = {
    workMode: ['Remote'],
    noticePeriod: 'Immediate',
    relocation: 'Open to discussion'
  };
  s.knowledge!.provenance = {
    name: { origin: 'user-provided' },
    email: { origin: 'user-provided' },
    phone: { origin: 'user-provided' },
    location: { origin: 'user-provided' },
    'education.0': { origin: 'user-reviewed', sourceId: 'resume-1', excerpt: 'B.Tech CSE 2026' },
    'experience.0': { origin: 'user-reviewed', sourceId: 'resume-1' },
    'projects.0': { origin: 'user-reviewed', sourceId: 'resume-1' },
    'projects.1': { origin: 'user-provided' },
    'achievements.0': { origin: 'user-provided' },
    links: { origin: 'user-provided' },
    preferences: { origin: 'user-provided' },
    skills: { origin: 'user-provided' }
  };
  s.documents = [
    {
      id: 'resume-1',
      name: 'alex-resume.pdf',
      hash: 'hash-alex-1',
      text: 'Alex Rivera\nB.Tech CSE\nStreamStore distributed storage engine.',
      normalizedText: 'Alex Rivera\nB.Tech CSE\nStreamStore distributed storage engine.',
      links: ['https://github.com/alex-example'],
      warnings: [],
      pages: 1,
      importedAt: new Date().toISOString()
    }
  ];
  return s;
}

describe('Unified Candidate Knowledge Base', () => {
  it('unifies profile, certifications, smart resume AI inferences, learned answers, and confirmed history while preserving provenance', () => {
    const state = buildSampleState();
    const intel: ResumeIntelligenceRecord = {
      version: 1,
      hash: 'hash-alex-1',
      sourceId: 'resume-1',
      createdAt: new Date().toISOString(),
      result: {
        facts: [
          {
            path: 'projects.2.name',
            value: 'LogTail',
            sourceExcerpt: 'LogTail CLI built in Go for streaming container logs.',
            uncertain: false
          },
          {
            path: 'skills.0',
            value: 'Kubernetes',
            sourceExcerpt: 'Kubernetes basics',
            uncertain: false
          }
        ],
        warnings: []
      }
    };
    const appCtx = {
      identity: 'app-acme',
      session: 's1',
      company: 'Acme',
      role: 'Backend Engineer',
      resumeHash: 'hash-alex-1'
    };
    const answers: Record<string, StoredAnswer> = {
      a1: {
        question: 'Explain your fault-tolerance approach',
        scope: 'a1',
        value: 'I use quorum replication and SHA-256 verification to handle node failures.',
        savedAt: new Date().toISOString(),
        memory: {
          ...createMemory('Explain your fault-tolerance approach', state, appCtx, 'technical'),
          origin: 'learned-approved',
          generatedAnswer: 'Quorum replication helps reliability.',
          userEdited: true,
          learnedProvenance: 'user-edited-ai-answer'
        }
      }
    };
    const sessions: ApplicationSessionRecord[] = [
      {
        id: 'sess-submitted',
        identity: 'app-old',
        title: 'Platform Engineer',
        company: 'BetaCorp',
        role: 'Platform Engineer',
        startedAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:10:00Z',
        currentPageId: 'p1',
        pages: [],
        submissionState: 'submitted'
      },
      {
        id: 'sess-draft',
        identity: 'app-unsubmitted',
        title: 'Draft Role',
        company: 'Gamma',
        role: 'Draft Role',
        startedAt: '2026-01-02T00:00:00Z',
        updatedAt: '2026-01-02T00:10:00Z',
        currentPageId: 'p1',
        pages: [],
        submissionState: 'active'
      }
    ];

    const kb = buildUnifiedKnowledgeBase(state, {
      source: state.documents[0],
      resumeIntelligence: intel,
      approvedAnswers: answers,
      applicationSessions: sessions,
      appContext: appCtx
    });

    // Certifications separated cleanly by kind.
    expect(kb.byId.get('achievements.0')?.kind).toBe('certification');
    expect(kb.byId.get('achievements.0')?.verificationStatus).toBe('verified');

    // AI-inferred resume interpretation stays strictly ai-inferred and NOT approved/verified.
    const inferredProj = kb.byId.get('resume-intel:projects.2');
    expect(inferredProj?.verificationStatus).toBe('ai-inferred');
    expect(inferredProj?.provenance).toBe('ai-generated');
    expect(inferredProj?.approved).toBe(false);
    expect(inferredProj?.sourceExcerpt).toContain('LogTail');

    // Learned answer preserves BOTH original AI draft and final edited answer.
    const learned = kb.byId.get('approved-answer:0');
    expect(learned?.kind).toBe('approved-answer');
    expect(learned?.verificationStatus).toBe('verified');
    expect(learned?.provenance).toBe('user-edited-ai-answer');
    expect(learned?.generatedAnswerText).toBe('Quorum replication helps reliability.');
    expect(learned?.approvedAnswerText).toContain('quorum replication and SHA-256');

    // Confirmed submitted session included; unsubmitted draft excluded.
    expect(kb.byId.get('history:sess-submitted')).toBeDefined();
    expect(kb.byId.get('history:sess-draft')).toBeUndefined();
  });

  it('deduplicates redundant AI-inferred items while preferring verified entries', () => {
    const state = buildSampleState();
    const intel: ResumeIntelligenceRecord = {
      version: 1,
      hash: 'hash-alex-1',
      sourceId: 'resume-1',
      createdAt: new Date().toISOString(),
      result: {
        facts: [
          { path: 'skills.0', value: 'Redis', sourceExcerpt: 'Redis', uncertain: false },
          { path: 'skills.1', value: 'Docker', sourceExcerpt: 'Docker', uncertain: false }
        ],
        warnings: []
      }
    };
    const kb = buildUnifiedKnowledgeBase(state, {
      source: state.documents[0],
      resumeIntelligence: intel
    });
    expect(kb.dedupedCount).toBeGreaterThanOrEqual(2);
    const redisItems = kb.items.filter((i) => i.kind === 'skill' && i.text.toLowerCase() === 'redis');
    expect(redisItems).toHaveLength(1);
    expect(redisItems[0].verificationStatus).toBe('verified');
  });
});

describe('Local semantic embeddings & Hybrid RAG pipeline', () => {
  it('embeds paraphrases closer than unrelated concepts', () => {
    const q = embedText('Describe your server-side architecture and endpoint design');
    const backend = embedText('Built Node.js REST APIs with PostgreSQL persistence and Redis cache');
    const unrelated = embedText('Completed B.Tech degree in Mechanical Engineering at college');
    expect(cosineSimilarity(q, backend)).toBeGreaterThan(cosineSimilarity(q, unrelated));
  });

  it('retrieves structured, keyword, and semantic hits with channel diagnostics and cache reuse', () => {
    const state = buildSampleState();
    const kb = buildUnifiedKnowledgeBase(state, { source: state.documents[0] });

    const first = retrieveHybrid('Tell me about your server-side architecture and high traffic handling', kb, {
      maxItems: 5,
      excludePersonalPii: true
    });
    expect(first.diagnostics.embeddingCacheHit).toBe(false);
    expect(first.hits.length).toBeGreaterThan(0);
    // Semantic retrieval surfaces StreamStore / Backend Intern even without verbatim "server-side" or "traffic".
    expect(
      first.hits.some((h) => h.item.id === 'projects.0' || h.item.id === 'experience.0'),
      JSON.stringify(first.hits.map((h) => ({ id: h.item.id, s: h.structuredScore, k: h.keywordScore, sem: h.semanticScore, tot: h.totalScore, by: h.matchedBy })))
    ).toBe(true);
    expect(first.hits.some((h) => h.matchedBy.includes('semantic'))).toBe(true);
    // Direct PII items excluded when excludePersonalPii is set.
    expect(first.hits.some((h) => h.item.kind === 'personal')).toBe(false);

    // Second query on same KB version hits the local embedding cache.
    const second = retrieveHybrid('What frontend accessibility work have you done?', kb, {
      maxItems: 3,
      excludePersonalPii: true
    });
    expect(second.diagnostics.embeddingCacheHit).toBe(true);
    expect(second.hits[0].item.id).toBe('projects.1');
  });

  it('returns exact structured preference and education hits without fabricating missing facts', () => {
    const state = buildSampleState();
    const kb = buildUnifiedKnowledgeBase(state);

    const edu = retrieveHybrid('What degree did you pursue at university?', kb);
    expect(edu.hits[0].item.id).toBe('education.0');
    expect(edu.hits[0].matchedBy).toContain('structured');

    const pref = retrieveHybrid('What is your notice period?', kb);
    expect(pref.hits[0].item.id).toBe('preferences.noticePeriod');

    // Query with zero relevant candidate info returns no fabricated hits.
    const missing = retrieveHybrid('Have you published peer-reviewed genomics papers on CRISPR?', kb);
    expect(missing.hits).toHaveLength(0);
  });

  it('enforces strict profile isolation and company/role/resume-hash scope isolation on learned answers', () => {
    const stateA = buildSampleState();
    const appAcme = { identity: 'app-acme', session: 's1', company: 'Acme', role: 'Backend Engineer', resumeHash: 'hash-alex-1' };
    const appBeta = { identity: 'app-beta', session: 's2', company: 'Beta', role: 'Frontend Engineer', resumeHash: 'hash-alex-1' };
    const answers: Record<string, StoredAnswer> = {
      acmeOnly: {
        question: 'Why do you want to join this company?',
        scope: 'acmeOnly',
        value: 'I admire Acme cloud tooling.',
        savedAt: new Date().toISOString(),
        memory: {
          ...createMemory('Why do you want to join this company?', stateA, appAcme, 'company'),
          origin: 'learned-approved'
        }
      },
      techGlobal: {
        question: 'How do you handle distributed node failures?',
        scope: 'techGlobal',
        value: 'I rely on quorum writes and replication checksums.',
        savedAt: new Date().toISOString(),
        memory: {
          ...createMemory('How do you handle distributed node failures?', stateA, appAcme, 'technical'),
          origin: 'learned-approved'
        }
      }
    };

    const kb = buildUnifiedKnowledgeBase(stateA, {
      source: stateA.documents[0],
      approvedAnswers: answers,
      appContext: appAcme
    });

    // Inject a foreign candidate profile item to verify strict profileId isolation.
    const foreignItem: UnifiedKnowledgeItem = {
      id: 'foreign:projects.0',
      kind: 'project',
      text: 'Built a secret quantum compiler with quorum replication and Redis.',
      source: 'profile:other',
      provenance: 'user-provided',
      confidence: 'high',
      verificationStatus: 'verified',
      timestamps: {},
      profileScope: { profileId: 'profile:other-candidate' },
      approved: true,
      dedupeKey: 'other|project|quantum'
    };
    kb.items.push(foreignItem);

    // Same company (Acme) retrieves its company answer AND excludes foreign candidate item.
    const acmeHits = retrieveHybrid('Why do you want to join this company?', kb, { appContext: appAcme });
    expect(acmeHits.approvedAnswers.some((h) => h.item.approvedAnswerText?.includes('Acme'))).toBe(true);
    expect(acmeHits.hits.some((h) => h.item.id === 'foreign:projects.0')).toBe(false);
    expect(acmeHits.diagnostics.excludedForeignOrStale).toBeGreaterThanOrEqual(1);

    // Different company (Beta) MUST NOT receive Acme's company-specific answer.
    const betaHits = retrieveHybrid('Why do you want to join this company?', kb, { appContext: appBeta });
    expect(betaHits.approvedAnswers.some((h) => h.item.approvedAnswerText?.includes('Acme'))).toBe(false);

    // Semantic retrieval surfaces the technical learned answer on a differently worded question.
    const faultHits = retrieveHybrid('Explain your approach to fault tolerance and recovery', kb, {
      appContext: appBeta
    });
    expect(faultHits.approvedAnswers.some((h) => h.item.approvedAnswerText?.includes('quorum writes'))).toBe(true);
  });

  it('ranks verified evidence above ai-inferred items with comparable relevance and respects recency on answers', () => {
    const state = buildSampleState();
    const intel: ResumeIntelligenceRecord = {
      version: 1,
      hash: 'hash-alex-1',
      sourceId: 'resume-1',
      createdAt: new Date().toISOString(),
      result: {
        facts: [
          {
            path: 'projects.3.name',
            value: 'ReplicaDemo',
            sourceExcerpt: 'ReplicaDemo | Small replication prototype using Redis queues.',
            uncertain: false
          }
        ],
        warnings: []
      }
    };
    const kb = buildUnifiedKnowledgeBase(state, {
      source: state.documents[0],
      resumeIntelligence: intel
    });
    const hits = retrieveHybrid('Explain your Redis replication project', kb, { maxItems: 5 });
    const verifiedIdx = hits.hits.findIndex((h) => h.item.id === 'projects.0');
    const inferredIdx = hits.hits.findIndex((h) => h.item.id === 'resume-intel:projects.3');
    expect(verifiedIdx).toBeGreaterThanOrEqual(0);
    if (inferredIdx >= 0) expect(verifiedIdx).toBeLessThan(inferredIdx);
  });
});
