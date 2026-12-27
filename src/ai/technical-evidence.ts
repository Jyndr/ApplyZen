import { canonicalSkill, skills } from '../features/profile/skill-catalog';
import { evidenceValues, withoutLinks } from './answer-context';
import type { AiEvidence } from './answer-assistance';

// Direction matters. A server framework supports a backend summary, but
// "backend" alone does not support a claim about any particular framework.
const topics = {
  backend: [
    /\b(?:back[- ]?end|server[- ]side)\b/i,
    /\b(?:express(?:\.js)?|fastapi|django|flask|spring boot|node\.?js|microservices?|rest(?:ful)? apis?|api endpoints?|(?:cache|postgresql|database|redis) service|quorum[- ]based writes)\b/i
  ],
  frontend: [
    /\b(?:front[- ]?end|client[- ]side|user interfaces?|ui)\b/i,
    /\b(?:react|vue|angular|html|css|type-safe client)\b/i
  ],
  distributed: [/\bdistributed\b/i, /\b(?:quorum|replication|sharding|multi[- ]zone)\b/i],
  database: [/\b(?:databases?|data persistence)\b/i, /\b(?:postgres(?:ql)?|mysql|sql|mongodb|sqlite)\b/i],
  storage: [/\bstorage\b/i, /\b(?:s3|object store)\b/i],
  uploads: [/\bupload(?:s|ing)?\b/i],
  resumable: [/\b(?:resum(?:e|able|ing)|restartable)\b/i],
  parallel: [/\b(?:parallel|concurrent)\b/i],
  integrity: [/\b(?:integrity|checksums?)\b/i, /\bsha-?256\b/i],
  access: [
    /\b(?:access control|secure (?:media |video |file )?access|authorization)\b/i,
    /\b(?:presigned|pre-signed|scoped api keys?|permissions?)\b/i
  ],
  authentication: [/\bauthentication\b/i, /\b(?:oauth|jwt|sign[- ]in|login)\b/i],
  asynchronous: [
    /\b(?:asynchronous|async|in the background|background (?:jobs?|processing)|event[- ]driven)\b/i,
    /\b(?:message queue|kafka)\b/i
  ],
  streaming: [/\bstreaming\b/i, /\bhls\b/i],
  caching: [/\bcach(?:e|es|ing)\b/i],
  api: [/\bapis?\b/i, /\b(?:endpoints?|restful|graphql)\b/i],
  testing: [/\btest(?:s|ing)\b/i, /\b(?:jest|vitest|playwright)\b/i],
  objectStore: [/\bobject (?:storage|store)\b/i, /\bs3\b/i],
  production: [/\b(?:production|real[- ]world users?|live customers?)\b/i],
  signing: [/\b(?:pre-?signed|signed (?:urls?|links?))\b/i],
  erasure: [/\b(?:erasure (?:codes?|coding)|reed[-– ]solomon)\b/i],
  quorum: [/\bquorum\b/i],
  redundancy: [
    /\b(?:redundancy|fault[- ]toleran(?:t|ce)|resilien(?:t|ce))\b/i,
    /\b(?:erasure coding|replication|fault recovery)\b/i
  ],
  multipart: [/\bmulti[- ]?part\b/i],
  video: [/\bvideos?\b/i, /\bhls\b/i],
  payments: [/\b(?:payments?|billing|checkout)\b/i, /\b(?:stripe|paypal)\b/i],
  blockchain: [/\bblockchain\b/i],
  machineLearning: [
    /\b(?:machine learning|deep learning|neural networks?|ML)\b/i,
    /\b(?:pytorch|tensorflow)\b/i
  ]
};

export function technicalTopics(text: string, source = false) {
  return Object.entries(topics)
    .filter(([, patterns]) => patterns[0].test(text) || (source && patterns[1]?.test(text)))
    .map(([key]) => key);
}

// Recognize the profile catalog and common names that aren't in the picker.
const technologies = new Set(
  [
    ...skills.filter((s) => !s.includes(' ')),
    'Kafka',
    'RabbitMQ',
    'HLS',
    'SHA256',
    'S3',
    'DynamoDB',
    'Cassandra',
    'GCP',
    'Spark',
    'Nginx',
    'JWT',
    'OAuth',
    'gRPC',
    'Scala',
    'Rails',
    'Spring',
    'NestJS',
    'Pulsar',
    'Svelte',
    'Stripe',
    'Supabase'
  ].map((s) => s.toLowerCase())
);
const tokenize = (text: string) =>
  text
    .replace(/\bsha-?256\b/gi, 'SHA256')
    .replace(/\bS3-(?:like|inspired|style|compatible)\b/gi, 'S3')
    .replace(/-(?:based|backed|powered|driven)\b/gi, '')
    .replace(/\bexpress\.js\b/gi, 'Express')
    .replace(/\bnode js\b/gi, 'Node.js')
    .match(/[a-z][a-z0-9+#]*(?:[.-][a-z0-9]+)*/gi) || [];
const canonical = (word: string) => canonicalSkill(word).toLowerCase();
const techTerms = (text: string) =>
  tokenize(text)
    .filter((w) => w.length > 2 || /^(?:Go|C|R|C#|JS|TS|S3)$/.test(w))
    .filter(
      (w) =>
        technologies.has(canonical(w)) ||
        (/[a-z][A-Z]|^[A-Z]{2,}/.test(w) &&
          !/^(?:API|APIs|UI|URL|URLs|CSE|MBA|ML|AI|CS|PhD|BTech|MTech)$/.test(w))
    )
    .map(canonical);

export const knownTechnologies = (text: string) => techTerms(text).filter(term => technologies.has(term));

export function sourceFacts(item: AiEvidence) {
  const text = withoutLinks(evidenceValues(item.text));
  let fields: Record<string, string> = {};
  if (item.text.startsWith('{') && text) fields = JSON.parse(item.text);
  const project = /^(?:resume-intel:)?projects\.\d+$/.test(item.id);
  const job = /^(?:resume-intel:)?experience\.\d+$/.test(item.id);
  const contributions = project
    ? fields.personalContributions
    : job
      ? fields.responsibilities
      : /^report\.[^.]+\.personalContributions$/.test(item.id)
        ? text
        : '';
  const passages = text.split(/(?<=[.!?;])\s+|\s*·\s*|\n+/);
  const personal =
    typeof contributions === 'string' && contributions
      ? contributions.split(/(?<=[.!?;])\s+|\s*·\s*|\n+/)
      // A candidate may describe their own work directly in the profile. A
      // repository author's first-person account never proves candidate identity.
      : item.id.startsWith('report.') ? []
      : passages.filter(
          (p) =>
            /\bI(?:['’]ve| have)?\s/i.test(p) ||
            // A verbatim action bullet is different from a structured
            // description of repository functionality.
            ((/^resume-intel:/.test(item.id) || !item.text.startsWith('{')) &&
              (job || project) &&
              /^(?:built|implemented|designed|developed|integrated|created|architected)\b/i.test(p))
        );
  return {
    id: item.id,
    text,
    fields,
    project,
    job,
    personal,
    passages,
    topics: technicalTopics(text, true),
    words: new Set(tokenize(text).map(canonical))
  };
}
export type SourceFacts = ReturnType<typeof sourceFacts>;

const actions = {
  built: /\b(?:built|created|developed|implemented|coded|programmed)\b/i,
  designed: /\b(?:designed|architected)\b/i,
  integrated: /\b(?:integrated|connected|combined)\b/i,
  led: /\b(?:led|leading|headed|managed|managing|supervised|directed|oversaw|spearheaded|team lead)\b/i,
  mentored: /\b(?:mentored|coached|trained)\b/i,
  owned: /\b(?:owned|solely|single-handedly|responsible for|in charge of|ownership of)\b/i,
  deployed: /\b(?:shipped|launched|released|deployed|deploying|rolled out)\b/i,
  scaled: /\bscaled\b/i,
  maintained: /\b(?:maintained|operated)\b/i,
  authored: /\b(?:authored|published)\b/i
};

function verifyActions(claim: string, sources: SourceFacts[], topics: string[], tech: string[]) {
  for (const [key, pattern] of Object.entries(actions)) {
    if (!pattern.test(claim)) continue;
    if (!/\b(?:I|my|we|our)\b/i.test(claim) && sources.some((e) => literalSupport(claim, e.text))) continue;
    // A personal verb needs a corresponding contribution on the same subject.
    // A repository description, or a different responsibility, is insufficient.
    const matches = sources.some((e) => {
      const relevant = e.personal.filter(
        (p) =>
          !/\b(?:never|did not|didn['’]t|not responsible)\b/i.test(p) &&
          (pattern.test(p) || (key === 'built' && /\barchitected\b/i.test(p)))
      );
      if (!relevant.length) return false;
      const combined = relevant.join(' ');
      const facts = technicalTopics(combined, true);
      const tools = techTerms(combined);
      // Don't transfer a contribution or its tools between projects.
      if (tech.some((t) => !e.words.has(t))) return false;
      if (topics.length)
        return (
          topics.every((t) => facts.includes(t)) &&
          (key !== 'integrated' || tech.every((t) => tools.includes(t)))
        );
      if (tech.length) return tech.every((t) => tools.includes(t));
      return literalSupport(claim, combined);
    });
    if (!matches) return 'AI response infers personal authorship or responsibility without evidence.';
  }
}

// Literal fallback for uncommon project names and specific descriptions.
// Generic connective words or a single incidental keyword cannot ground prose.
function literalSupport(claim: string, text: string) {
  const phrase = claim
    .toLowerCase()
    .replace(/^i (?:have |used? |built |developed )?/, '')
    .replace(/[.!?]+$/, '')
    .trim();
  return phrase.length >= 3 && text.toLowerCase().includes(phrase);
}

export function technicalSupport(claim: string, sources: SourceFacts[]) {
  // A contribution to one component does not establish authorship of a named project.
  const ownership = /\b(?:I|we) (?:personally |also |have )?(?:built|created|designed|developed|implemented|owned|led) (?:the )?(.+)/i;
  const subject = claim.match(ownership)?.[1].toLowerCase();
  if (subject && sources.some(e => {
    const name = e.project && e.fields.name?.trim().toLowerCase();
    if (!name || !(subject === name || (subject.startsWith(name) &&
        /^(?:[.,!]|\s+(?:project\b|using\b|with\b|for\b|in\b|from\b|and\b))/.test(subject.slice(name.length))))) return false;
    return !e.personal.some(p => p.match(ownership)?.[1].toLowerCase().startsWith(name));
  })) return { error: 'AI response infers personal authorship of an entire project.' };
  const tech = techTerms(claim);
  // An S3-inspired design doesn't establish use of the hosted service.
  if (
    /\bS3\b(?![- ](?:like|inspired|style|compatible))/i.test(claim) &&
    !sources.some((e) => /\bS3\b(?![- ](?:like|inspired|style|compatible))/i.test(e.text))
  )
    return { error: 'AI claimed an unsupported service.' };
  const topics = technicalTopics(claim);
  if (/\b(?:full[- ]?stack)\b/i.test(claim)) topics.push('backend', 'frontend');
  const practical =
    /\b(?:hands[- ]on|practical|building|implementing|developing|(?:my|the|our) projects?|(?:I|we) (?:have )?used|project uses?)\b/i.test(
      claim
    );
  const pool = practical ? sources.filter((e) => e.project || e.job || e.personal.length) : sources;

  for (const [, name] of claim.matchAll(/\b(?:used?|using|with|via|on) ([A-Z][a-zA-Z0-9.#+-]*)/g)) {
    const term = tokenize(name)[0] || name;
    if (
      !/^(?:I|API|APIs|UI|URLs?|Express\.js)$/i.test(term) &&
      !pool.some((e) => e.words.has(canonical(term)))
    )
      return { error: 'AI named an unsupported tool or project.' };
  }
  if (tech.some((t) => !pool.some((e) => e.words.has(t))))
    return { error: 'AI claimed a technology absent from the cited evidence.' };
  if (topics.some((t) => !pool.some((e) => e.topics.includes(t))))
    return { error: 'AI described an unsupported area of experience.' };
  const error = verifyActions(claim, pool, topics, tech);
  if (error) return { error };
  return {
    grounded: Boolean(
      tech.length ||
        topics.length ||
        pool.some(
          (e) =>
            literalSupport(claim, e.text) ||
            (e.fields.name && claim.toLowerCase().includes(e.fields.name.toLowerCase()))
        )
    )
  };
}
