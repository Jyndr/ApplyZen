import { canonicalSkill } from '../../features/profile/skill-catalog';

// Lightweight local-first dense semantic embeddings (512-dim L2-normalized Float32Array).
// Zero external API calls, zero vector database infrastructure, deterministic across runs.
const VECTOR_DIM = 512;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'you', 'our', 'using', 'used',
  'was', 'were', 'have', 'has', 'had', 'are', 'its', 'into', 'about', 'can', 'could', 'would',
  'will', 'should', 'describe', 'explain', 'tell', 'what', 'which', 'how', 'did', 'does', 'do',
  'any', 'some', 'such', 'also', 'very', 'more', 'most', 'not', 'but', 'all', 'been', 'being',
  'who', 'whom', 'when', 'where', 'why', 'here', 'there', 'their', 'them', 'they', 'his', 'her',
  'she', 'him', 'out', 'off', 'over', 'under', 'then', 'than', 'just', 'like', 'only', 'both'
]);

// Domain concept clusters map semantically related vocabulary onto shared concept coordinates,
// letting cosine similarity connect paraphrases even when surface tokens differ completely.
const CONCEPT_CLUSTERS: Record<string, string[]> = {
  _c_backend: ['backend', 'server', 'serverside', 'api', 'apis', 'rest', 'restful', 'graphql', 'grpc', 'endpoint', 'endpoints', 'microservice', 'microservices', 'express', 'expressjs', 'fastapi', 'django', 'flask', 'spring', 'springboot', 'nestjs', 'node', 'nodejs', 'service', 'services', 'middleware', 'webhook', 'route', 'routing', 'architecture', 'architect', 'architected', 'system', 'systems', 'engine'],
  _c_frontend: ['frontend', 'clientside', 'ui', 'ux', 'interface', 'react', 'reactjs', 'vue', 'angular', 'svelte', 'nextjs', 'html', 'css', 'tailwind', 'dom', 'browser', 'responsive', 'component', 'components', 'accessibility', 'aria', 'wcag', 'keyboard'],
  _c_database: ['database', 'databases', 'db', 'sql', 'nosql', 'postgres', 'postgresql', 'mysql', 'sqlite', 'mongodb', 'mongo', 'redis', 'dynamodb', 'cassandra', 'supabase', 'prisma', 'orm', 'schema', 'index', 'indexing', 'query', 'persistence', 'storage', 'transactions'],
  _c_distributed: ['distributed', 'replication', 'replica', 'quorum', 'shard', 'sharding', 'consensus', 'raft', 'paxos', 'fault', 'faults', 'faulttolerant', 'tolerance', 'tolerant', 'failure', 'failures', 'recovery', 'recover', 'resilient', 'resilience', 'redundancy', 'erasure', 'failover', 'multizone', 'cluster', 'highavailability', 'consistency'],
  _c_messaging: ['queue', 'queues', 'async', 'asynchronous', 'background', 'worker', 'kafka', 'rabbitmq', 'pulsar', 'pubsub', 'event', 'eventdriven', 'stream', 'streaming', 'broker', 'webhook', 'pipeline'],
  _c_performance: ['performance', 'latency', 'throughput', 'scale', 'scalable', 'scalability', 'cache', 'caching', 'memoization', 'optimize', 'optimized', 'optimization', 'fast', 'faster', 'speed', 'profiling', 'bottleneck', 'load', 'traffic', 'concurrency', 'concurrent', 'parallel'],
  _c_security: ['security', 'secure', 'auth', 'authentication', 'authorization', 'oauth', 'jwt', 'rbac', 'session', 'sessions', 'encrypt', 'encrypted', 'encryption', 'crypto', 'checksum', 'sha256', 'integrity', 'presigned', 'signed', 'permission', 'permissions', 'csrf', 'xss', 'sanitiz'],
  _c_cloud: ['cloud', 'aws', 's3', 'ec2', 'lambda', 'gcp', 'azure', 'docker', 'container', 'containers', 'kubernetes', 'k8s', 'ci', 'cd', 'cicd', 'deploy', 'deployed', 'deployment', 'devops', 'terraform', 'infra', 'infrastructure', 'production', 'monitoring'],
  _c_testing: ['test', 'tests', 'testing', 'unit', 'integration', 'e2e', 'playwright', 'vitest', 'jest', 'cypress', 'qa', 'coverage', 'regression', 'benchmark', 'debugging', 'debug'],
  _c_media: ['video', 'videos', 'media', 'audio', 'hls', 'dash', 'transcode', 'transcoding', 'upload', 'uploads', 'uploading', 'multipart', 'chunk', 'chunked', 'resumable', 'streaming', 'blob', 'objectstore'],
  _c_ml: ['ml', 'machine', 'learning', 'ai', 'llm', 'transformer', 'transformers', 'attention', 'neural', 'deep', 'pytorch', 'tensorflow', 'nlp', 'rag', 'embedding', 'embeddings', 'vector', 'model', 'models'],
  _c_leadership: ['lead', 'led', 'leader', 'leadership', 'mentor', 'mentored', 'mentoring', 'manage', 'managed', 'management', 'team', 'collaborate', 'collaborated', 'collaboration', 'crossfunctional', 'agile', 'scrum', 'ownership', 'review', 'codeview'],
  _c_education: ['education', 'academic', 'university', 'college', 'institute', 'school', 'degree', 'bachelor', 'btech', 'be', 'bs', 'bsc', 'master', 'mtech', 'me', 'ms', 'msc', 'phd', 'doctorate', 'major', 'specialization', 'branch', 'gpa', 'cgpa', 'grade', 'graduation', 'graduate', 'coursework'],
  _c_career: ['work', 'job', 'role', 'position', 'career', 'employment', 'employed', 'employer', 'company', 'intern', 'internship', 'interned', 'experience', 'history', 'prior', 'previous', 'current', 'responsibilities', 'contributions', 'built', 'developed', 'designed', 'architected'],
  _c_availability: ['availability', 'available', 'start', 'startdate', 'join', 'joining', 'notice', 'noticeperiod', 'immediate', 'immediately', 'asap', 'onboard', 'onboarding', 'relocate', 'relocation', 'move', 'remote', 'hybrid', 'onsite', 'wfh', 'office', 'fulltime', 'parttime', 'duration', 'hours'],
  _c_location: ['location', 'city', 'state', 'province', 'country', 'postal', 'postalcode', 'zip', 'zipcode', 'pin', 'pincode', 'address', 'street', 'locality', 'based', 'reside', 'residence', 'live'],
  _c_motivation: ['fit', 'suitable', 'suitability', 'hire', 'join', 'motivation', 'motivated', 'interest', 'interested', 'strength', 'strengths', 'value', 'bring', 'qualify', 'qualified', 'standout', 'about', 'background', 'summary', 'introduce']
};

const TERM_TO_CONCEPTS = new Map<string, string[]>();
for (const [concept, members] of Object.entries(CONCEPT_CLUSTERS)) {
  for (const m of members) {
    const existing = TERM_TO_CONCEPTS.get(m);
    if (existing) existing.push(concept);
    else TERM_TO_CONCEPTS.set(m, [concept]);
  }
}

function stemToken(token: string): string {
  if (token.length <= 4) return token;
  if (token.endsWith('ization') || token.endsWith('isation')) return token.slice(0, -7);
  if (token.endsWith('ication')) return token.slice(0, -5);
  if (token.endsWith('ments')) return token.slice(0, -5);
  if (token.endsWith('ment')) return token.slice(0, -4);
  if (token.endsWith('ness')) return token.slice(0, -4);
  if (token.endsWith('tion') || token.endsWith('sion')) return token.slice(0, -3);
  if (token.endsWith('ity') && token.length > 6) return token.slice(0, -3);
  if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
  if (token.endsWith('ied')) return token.slice(0, -3) + 'y';
  if (token.endsWith('ies') && token.length > 4) return token.slice(0, -3) + 'y';
  if (token.endsWith('ed') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('er') && token.length > 5) return token.slice(0, -2);
  if (token.endsWith('es') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 4) return token.slice(0, -1);
  return token;
}

/** Tokenize text preserving canonical technical symbols (C++, C#, Node.js, etc.). */
export function tokenizeText(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/([a-z0-9]+)[-/]([a-z0-9]+)/g, '$1$2 $1 $2')
    .match(/[a-z0-9][a-z0-9+#.]*/g) || [];
  const out: string[] = [];
  for (const part of raw) {
    const clean = part.replace(/^\.+|\.+$/g, '');
    if (clean.length < 2 && !/^[cr]$/i.test(clean)) continue;
    if (STOP_WORDS.has(clean)) continue;
    out.push(clean);
  }
  return out;
}

function fnv1a(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function addFeature(vec: Float32Array, feature: string, weight: number) {
  const h = fnv1a(feature);
  const idx = h % VECTOR_DIM;
  const sign = (fnv1a(feature, 0x9e3779b1) & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

function normalizeVec(vec: Float32Array): Float32Array {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm > 1e-9) {
    for (let i = 0; i < vec.length; i++) vec[i] /= norm;
  }
  return vec;
}

/**
 * Generates a compact, L2-normalized local embedding vector combining:
 * - Raw + canonical skill tokens
 * - Lightweight stemmed tokens
 * - Shared semantic domain concept coordinates
 * - Character 3-grams / 4-grams (handles spelling & hyphenation variants)
 */
export function embedText(text: string, idf?: Map<string, number>): Float32Array {
  const vec = new Float32Array(VECTOR_DIM);
  const tokens = tokenizeText(text);
  if (!tokens.length) return vec;

  const counts = new Map<string, number>();
  for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1);

  for (const [token, tfRaw] of counts) {
    const tf = 1 + Math.log(tfRaw);
    const weight = tf * (idf?.get(token) ?? 1);
    const canon = String(canonicalSkill(token)).toLowerCase().replace(/[^a-z0-9+#]/g, '');
    const alpha = token.replace(/[^a-z0-9]/g, '');
    const stem = stemToken(alpha);

    addFeature(vec, `t:${token}`, weight * 1.4);
    if (canon && canon !== alpha) addFeature(vec, `k:${canon}`, weight * 1.8);
    if (stem && stem !== token) addFeature(vec, `s:${stem}`, weight * 1.0);

    // Concept expansion boosts paraphrase recall (e.g., "server-side" <-> "Node.js API").
    const concepts = new Set<string>([
      ...(TERM_TO_CONCEPTS.get(alpha) || []),
      ...(TERM_TO_CONCEPTS.get(stem) || []),
      ...(TERM_TO_CONCEPTS.get(canon) || [])
    ]);
    for (const c of concepts) addFeature(vec, c, weight * 1.9);

    // Character n-grams only for meaningful length words to preserve fuzzy/morphological matching.
    if (alpha.length >= 4 && alpha.length <= 24) {
      for (let i = 0; i <= alpha.length - 3; i++) {
        addFeature(vec, `g3:${alpha.slice(i, i + 3)}`, weight * 0.1);
      }
      if (alpha.length >= 5) {
        for (let i = 0; i <= alpha.length - 4; i++) {
          addFeature(vec, `g4:${alpha.slice(i, i + 4)}`, weight * 0.08);
        }
      }
    }
  }

  return normalizeVec(vec);
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return dot > 0 ? Math.min(1, dot) : 0;
}

export interface LocalVectorIndex {
  version: string;
  idf: Map<string, number>;
  vectors: Map<string, Float32Array>;
  docLengths: Map<string, number>;
  avgDocLength: number;
  docCount: number;
  termFreqs: Map<string, Map<string, number>>;
}

const indexCache = new Map<string, { index: LocalVectorIndex; documents: string }>();
const MAX_CACHED_INDICES = 12;

export function clearEmbeddingCache() {
  indexCache.clear();
}

/**
 * Builds or retrieves a cached local TF-IDF + BM25 + dense vector index for a knowledge base.
 */
export function buildOrGetVectorIndex(
  version: string,
  documents: Array<{ id: string; text: string }>
): { index: LocalVectorIndex; cacheHit: boolean } {
  const cached = indexCache.get(version);
  const content = JSON.stringify(documents.map(doc => [doc.id, doc.text]));
  if (cached?.documents === content) return { index: cached.index, cacheHit: true };

  const docCount = documents.length || 1;
  const df = new Map<string, number>();
  const termFreqs = new Map<string, Map<string, number>>();
  const docLengths = new Map<string, number>();
  let totalLength = 0;

  for (const doc of documents) {
    const tokens = tokenizeText(doc.text);
    docLengths.set(doc.id, tokens.length);
    totalLength += tokens.length;
    const tf = new Map<string, number>();
    const seen = new Set<string>();
    for (const raw of tokens) {
      tf.set(raw, (tf.get(raw) || 0) + 1);
      const stem = stemToken(raw.replace(/[^a-z0-9]/g, ''));
      if (stem !== raw) tf.set(stem, (tf.get(stem) || 0) + 0.6);
      if (!seen.has(raw)) {
        seen.add(raw);
        df.set(raw, (df.get(raw) || 0) + 1);
      }
    }
    termFreqs.set(doc.id, tf);
  }

  const idf = new Map<string, number>();
  for (const [term, count] of df) {
    idf.set(term, Math.log(1 + (docCount - count + 0.5) / (count + 0.5)));
  }

  const vectors = new Map<string, Float32Array>();
  for (const doc of documents) {
    vectors.set(doc.id, embedText(doc.text, idf));
  }

  const index: LocalVectorIndex = {
    version,
    idf,
    vectors,
    docLengths,
    avgDocLength: totalLength / docCount || 1,
    docCount,
    termFreqs
  };
  indexCache.set(version, { documents: content, index });
  if (indexCache.size > MAX_CACHED_INDICES) {
    indexCache.delete(indexCache.keys().next().value!);
  }
  return { index, cacheHit: false };
}

/**
 * Lightweight BM25 keyword relevance score for a tokenized query against an indexed document.
 */
export function bm25Score(queryTokens: string[], docId: string, index: LocalVectorIndex): number {
  const tf = index.termFreqs.get(docId);
  if (!tf || !queryTokens.length) return 0;
  const docLen = index.docLengths.get(docId) || 1;
  const k1 = 1.2;
  const b = 0.75;
  let score = 0;
  for (const q of new Set(queryTokens)) {
    const rawFreq = tf.get(q) || 0;
    const stem = stemToken(q.replace(/[^a-z0-9]/g, ''));
    const freq = rawFreq > 0 ? rawFreq : tf.get(stem) || 0;
    if (freq <= 0) continue;
    const termIdf = index.idf.get(q) ?? 1.0;
    const denom = freq + k1 * (1 - b + (b * docLen) / Math.max(1, index.avgDocLength));
    score += termIdf * ((freq * (k1 + 1)) / denom);
  }
  return score;
}
