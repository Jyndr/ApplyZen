import type { Source } from '../profile/candidate-model';

export interface UploadRequirements {
  accept?: string;
  maxFileBytes?: number;
  instructions?: string;
}
const formats: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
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
  if (
    rules.length &&
    !rules.some(
      (rule) =>
        rule === mime ||
        rule === '*/*' ||
        (rule.endsWith('/*') && mime.startsWith(rule.slice(0, -1))) ||
        (rule.startsWith('.') && name.endsWith(rule))
    )
  )
    return 'This upload accepts ' + accept + '. Select a compatible file.';
  if (/\bpdf\b/i.test(instructions) && !/\b(?:docx?|txt|text)\b/i.test(instructions) && !name.endsWith('.pdf'))
    return 'This upload requires a PDF.';
  const limit = requirements.maxFileBytes || sizeLimit(instructions);
  if (limit && file.size !== undefined && file.size > limit)
    return 'The selected file exceeds this upload’s size limit.';
}

export function compatibleResumes(documents: Source[], requirements: UploadRequirements) {
  return [...documents].reverse().filter((doc) => !incompatibility(doc, requirements));
}

export async function findOriginal(
  documents: Source[],
  requirements: UploadRequirements,
  read: (id: string) => Promise<File | undefined>
) {
  // Older snapshots may have no size metadata or no corresponding IndexedDB record.
  for (const source of compatibleResumes(documents, requirements)) {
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
