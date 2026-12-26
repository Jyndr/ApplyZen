import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { cleanUrl, dedupeUrls, safeLink, type Source } from '../../features/profile/candidate-model';
import { associateAnnotations, layoutText } from './pdf-layout';
import { normalize } from './resume-parser';
export async function readDocumentBytes(file: File) {
  if (file.size > 10 * 1024 * 1024) throw Error('Maximum import size is 10 MB');
  const data = await file.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  return { data, hash };
}
export async function extract(file: File, bytes?: Awaited<ReturnType<typeof readDocumentBytes>>): Promise<Source> {
  const { data, hash } = bytes || await readDocumentBytes(file);
  let text = '',
    normalizedPdf = '',
    pages = 1;
  const links: string[] = [],
    warnings: string[] = [];
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'txt') {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } else if (ext === 'docx') {
    const { default: mammoth } = await import('mammoth');
    const result = await mammoth.convertToHtml({ arrayBuffer: data });
    const doc = new DOMParser().parseFromString(result.value, 'text/html');
    doc.querySelectorAll('a[href]').forEach((a) => {
      const link = safeLink(a.getAttribute('href') || '');
      if (link) links.push(link);
    });
    doc.querySelectorAll('p,tr,li,h1,h2,h3').forEach((el) => el.append('\n'));
    text = doc.body.textContent || '';
    doc.querySelectorAll('a[href]').forEach((a) => {
      const url = safeLink(a.getAttribute('href') || '');
      if (url && !a.textContent?.includes(url)) a.append(' ' + url);
    });
    normalizedPdf = doc.body.textContent || '';
    warnings.push(
      ...result.messages.map((m) => m.message),
      'DOCX visual layout is not preserved; review tables and reading order.'
    );
  } else if (ext === 'pdf') {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    const task = pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: true });
    const pdf = await task.promise;
    try {
      pages = pdf.numPages;
      if (pages > 100) throw Error('Maximum PDF length is 100 pages');
      for (let n = 1; n <= pages; n++) {
        const page = await pdf.getPage(n);
        const content = await page.getTextContent();
        const parts = content.items.filter((i): i is TextItem => 'str' in i);
        const pageText = parts.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join('');
        text += `\n[Page ${n}]\n${pageText}`;
        const annotations = (await page.getAnnotations()).filter((a) => a.url && safeLink(a.url));
        for (const a of annotations) links.push(safeLink(a.url)!);
        const associated = associateAnnotations(
          parts,
          annotations.filter((a) => a.rect).map((a) => ({ url: safeLink(a.url)!, rect: a.rect }))
        );
        const ordered = layoutText(associated.items, page.getViewport({ scale: 1 }).width);
        const pageNormalized = ordered.text;
        if (associated.uncertain)
          warnings.push(
            `Page ${n}: ${associated.uncertain} links could not be associated; left in professional links for review.`
          );
        if (ordered.twoColumns) warnings.push(`Page ${n}: two-column ordering inferred; verify the draft.`);
        if (pageText.trim().length < 40)
          warnings.push(`Page ${n}: little or no readable text; scanned content may require OCR (not available).`);
        normalizedPdf += `\n[Page ${n}]\n${pageNormalized}`;
      }
      warnings.push(
        'PDF content order may differ from visual reading order, especially in columns. Verify against the original.'
      );
    } finally {
      await task.destroy();
    }
  } else throw Error('Choose a PDF, DOCX or UTF-8 TXT document');
  for (const match of text.match(/https?:\/\/[^\s<>"')]+/g) || []) {
    const link = cleanUrl(match);
    if (link) links.push(link);
  }
  if (text.trim().length < 80) warnings.push('Sparse extraction: candidate information may be missing.');
  if (text.includes('\ufffd')) warnings.push('Unrecognized characters found.');
  if (text.length > 500000) throw Error('Extracted document exceeds 500,000 characters');
  return {
    id: crypto.randomUUID(),
    name: file.name,
    size: file.size,
    type: file.type,
    hash,
    text,
    originalText: text,
    normalizedText: normalize(normalizedPdf || text),
    links: dedupeUrls(links),
    warnings,
    pages,
    importedAt: new Date().toISOString()
  };
}
