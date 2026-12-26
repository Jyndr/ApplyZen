import type { Source } from '../profile/candidate-model';

export interface UploadRequirements {
  accept?: string;
  maxFileBytes?: number;
  instructions?: string;
}
export interface ResumeRelevanceContext {
  jobTitle?: string;
  jobDescription?: string;
}
const formats: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

export function fileMime(name: string, type?: string) {
  if (type && type !== 'application/octet-stream') return type.toLowerCase();
  return formats[name.split('.').pop()?.toLowerCase() || ''] || 'application/octet-stream';
}

export function sizeLimit(text: string) {
  const size =
    text.match(
      /(?:max(?:imum)?(?: file)?(?: size)?|up to|limit(?: of)?)\s*:?\s*(\d+(?:\.\d+)?)\s*(mb|gb|kb)\b/i
    ) || text.match(/(\d+(?:\.\d+)?)\s*(mb|gb|kb)\s*(?:max(?:imum)?|limit)\b/i);
  if (!size) return;
  const units: Record<string, number> = { kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 };
  return Number(size[1]) * units[size[2].toLowerCase()];
}

export function incompatibility(
  file: { name: string; type?: string; size?: number },
  requirements: UploadRequirements
) {
  const { accept = '', instructions = '' } = requirements;
  const rules = accept
    .toLowerCase()
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const name = file.name.toLowerCase(),
    mime = fileMime(name, file.type);
  const acceptMatches =
    rules.length > 0 &&
    rules.some(
      (rule) =>
        rule === mime ||
        rule === '*/*' ||
        (rule.endsWith('/*') && mime.startsWith(rule.slice(0, -1))) ||
        (rule.startsWith('.') && name.endsWith(rule))
    );
  if (rules.length && !acceptMatches) return 'This upload accepts ' + accept + '. Select a compatible file.';
  // When an explicit accept attribute permits this file, don't falsely reject it just because
  // instructional prose mentions "PDF" (e.g., "PDF preferred").
  const pdfStrictlyRequired =
    /\b(?:pdf\s+only|only\s+pdf|must\s+be\s+(?:a\s+)?pdf|require(?:s|d)?\s+(?:a\s+)?pdf)\b/i.test(
      instructions
    );
  if (
    !name.endsWith('.pdf') &&
    (rules.length
      ? pdfStrictlyRequired && !acceptMatches
      : /\bpdf\b/i.test(instructions) && !/\b(?:docx?|word|txt|text|rtf|odt)\b/i.test(instructions))
  )
    return 'This upload requires a PDF.';
  const limit = requirements.maxFileBytes || sizeLimit(instructions);
  if (limit && file.size !== undefined && file.size > limit)
    return 'The selected file exceeds this upload’s size limit.';
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'your',
  'our',
  'are',
  'was',
  'were',
  'have',
  'has',
  'had',
  'will',
  'into',
  'about',
  'role',
  'job',
  'resume',
  'upload',
  'file',
  'application',
  'position',
  'candidate',
  'team',
  'work',
  'experience',
  'years',
  'pdf',
  'docx',
  'doc',
  'txt'
]);

function relevanceTokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z0-9+#.-]{1,}/g) || []).filter(
    (t) => t.length >= 2 && !STOP_WORDS.has(t)
  );
}

export function resumeRelevanceScore(
  doc: Source,
  context?: ResumeRelevanceContext,
  instructions = ''
): number {
  const target = new Set(
    relevanceTokens([context?.jobTitle || '', context?.jobDescription || '', instructions].join(' '))
  );
  if (!target.size) return 0;
  const docNameTokens = new Set(relevanceTokens(doc.name.replace(/[._-]+/g, ' ')));
  const docTextTokens = new Set(relevanceTokens((doc.text || '').slice(0, 4000)));
  let score = 0;
  for (const tok of target) {
    if (docNameTokens.has(tok)) score += 3;
    else if (docTextTokens.has(tok)) score += 1;
  }
  return score;
}

export function compatibleResumes(
  documents: Source[],
  requirements: UploadRequirements,
  context?: ResumeRelevanceContext
) {
  const newestFirst = [...documents].reverse().filter((doc) => !doc.pendingReview && !incompatibility(doc, requirements));
  if (newestFirst.length <= 1 || (!context?.jobTitle && !context?.jobDescription)) return newestFirst;
  return newestFirst
    .map((doc, idx) => ({
      doc,
      idx,
      score: resumeRelevanceScore(doc, context, requirements.instructions)
    }))
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((entry) => entry.doc);
}

export async function findOriginal(
  documents: Source[],
  requirements: UploadRequirements,
  read: (id: string) => Promise<File | undefined>,
  opts?: { preferredDocId?: string; context?: ResumeRelevanceContext }
) {
  const ordered = compatibleResumes(documents, requirements, opts?.context);
  if (opts?.preferredDocId) {
    const source = ordered.find((doc) => doc.id === opts.preferredDocId);
    if (!source) return;
    const file = await read(source.id);
    return file && !incompatibility(file, requirements) ? { source, file } : undefined;
  }
  // Older snapshots may have no size metadata or no corresponding IndexedDB record.
  for (const source of ordered) {
    const file = await read(source.id);
    if (file && !incompatibility(file, requirements)) return { source, file };
  }
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function resumePayload(file: File) {
  return { name: file.name, mimeType: fileMime(file.name, file.type), base64: await fileToBase64(file) };
}
