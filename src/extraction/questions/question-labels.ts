import { promptText } from './prompt-block';
import { ariaOptionText, optionLabel, resolveWrapperLabel } from '../../content/widget-adapters';
import { type RawFieldDescriptor } from '../../core/questions/field-classifier';
import {
  type ExtractionCertainty,
  type ExtractionStrategy,
  type UniversalQuestion
} from '../../core/questions/question-model';
import { ownControlCount, readCleanHeadingOrLabel } from './document-controls';

import {
  cleanText,
  GENERIC_UPLOAD_BTN_RE,
  isGeneratedIdLabel,
  isRenderedVisible,
  isUsableLabel,
  MAX_INSTRUCTIONS_LEN,
  NON_LABEL_UI_RE,
  normalizeQuestionText,
  qAll,
  rootLookupById,
  SENSITIVE_NAME_RE,
  stripTrailingMarkers,
  TEXT_PROMPT_CUE_RE
} from './document-controls';
import { extractLimits, extractSectionContext } from './question-attributes';
export interface LabelCandidate {
  text: string;
  strategy: ExtractionStrategy;
  evidence: string;
  source: RawFieldDescriptor['labelSource'];
  score: number;
}

/** Strategy A: explicit accessibility and HTML label associations. */
export function explicitLabelCandidates(
  el: Element,
  doc: Document
): {
  candidates: LabelCandidate[];
  instructions: string;
} {
  const candidates: LabelCandidate[] = [];
  let instructions = '';

  const describedBy = el.getAttribute('aria-describedby');
  if (describedBy) {
    const parts = describedBy
      .split(/\s+/)
      .map((id) => promptText(rootLookupById(el, doc, id)))
      .filter(Boolean);
    if (parts.length) instructions = cleanText(parts.join(' '), MAX_INSTRUCTIONS_LEN);
  }

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => promptText(rootLookupById(el, doc, id)))
      .filter(Boolean);
    const joined = cleanText(parts.join(' '), Infinity);
    if (joined && isUsableLabel(joined, Infinity)) {
      candidates.push({
        text: joined,
        strategy: 'explicit-association',
        evidence: `aria-labelledby="${labelledBy}"`,
        source: 'aria-labelledby',
        score: 100
      });
    }
  }

  const ariaLabel = cleanText(el.getAttribute('aria-label'), Infinity);
  if (ariaLabel && isUsableLabel(ariaLabel, Infinity)) {
    candidates.push({
      text: ariaLabel,
      strategy: 'explicit-association',
      evidence: 'aria-label',
      source: 'aria-label',
      score: 96
    });
  }

  const id = el.getAttribute('id');
  if (id) {
    const root = el.getRootNode();
    const labelEl =
      (root instanceof ShadowRoot ? root : doc).querySelector(`label[for="${CSS.escape(id)}"]`);
    if (labelEl && !labelEl.closest('[aria-hidden=true],[hidden],[inert]')) {
      const txt = promptText(labelEl);
      const isGenericUpload =
        el instanceof HTMLInputElement && el.type.toLowerCase() === 'file' && GENERIC_UPLOAD_BTN_RE.test(txt);
      if (txt && !isGenericUpload && isUsableLabel(txt, Infinity)) {
        candidates.push({
          text: txt,
          strategy: 'explicit-association',
          evidence: `label[for="${id}"]`,
          source: 'label-for',
          score: 98
        });
      }
    }
  }

  const wrapping = el.closest('label');
  if (wrapping) {
    const appLabel = wrapping.querySelector('.application-label');
    if (appLabel && !appLabel.contains(el)) {
      const txt = readCleanHeadingOrLabel(appLabel);
      if (txt && isUsableLabel(txt, Infinity)) {
        candidates.push({
          text: txt,
          strategy: 'explicit-association',
          evidence: 'wrapping <label> (.application-label)',
          source: 'wrapping-label',
          score: 96
        });
      }
    } else {
      const clone = wrapping.cloneNode(true) as HTMLElement;
      clone
        .querySelectorAll(
          'input, textarea, select, [role="combobox"], [role="listbox"], button, a, svg, script, style, .application-field, .dropdown-container, .dropdown-no-results, [aria-live], [role="status"], [role="alert"], .resume-upload-failure, .resume-upload-working, .resume-upload-success, [style*="display: none"], [style*="display:none"]'
        )
        .forEach((child) => child.remove());
      const txt = promptText(clone);
      if (txt && isUsableLabel(txt, Infinity)) {
        candidates.push({
          text: txt,
          strategy: 'explicit-association',
          evidence: 'wrapping <label>',
          source: 'wrapping-label',
          score: 94
        });
      }
    }
  }

  const fieldset = el.closest('fieldset');
  const legend = fieldset?.querySelector('legend');
  if (
    legend &&
    (!fieldset?.querySelectorAll('input:not([type="hidden"]), textarea, select').length ||
      fieldset.querySelectorAll('input:not([type="hidden"]), textarea, select').length === 1)
  ) {
    const txt = promptText(legend);
    if (txt && isUsableLabel(txt)) {
      candidates.push({
        text: txt,
        strategy: 'explicit-association',
        evidence: 'fieldset <legend>',
        source: 'legend',
        score: 88
      });
    }
  }

  return { candidates, instructions };
}

const QUESTION_HEADING_SELECTOR =
  'legend, [role="heading"], h1, h2, h3, h4, h5, h6, label:not(:has(input, select, textarea))';
function questionHeadings(container: Element): Element[] {
  return Array.from(container.querySelectorAll(QUESTION_HEADING_SELECTOR)).filter(
    (h) =>
      !h.closest('[role="option"], [role="radio"], [role="checkbox"]') &&
      !h.querySelector('input, select, textarea, [role="radio"], [role="checkbox"]') &&
      !(
        h instanceof HTMLLabelElement &&
        h.htmlFor &&
        /^(?:radio|checkbox)$/.test(
          (rootLookupById(h, h.ownerDocument, h.htmlFor) as HTMLInputElement | null)?.type || ''
        )
      ) &&
      isUsableLabel(readCleanHeadingOrLabel(h), Infinity)
  );
}
export function questionHeadingIn(container: Element, before?: Element): Element | null {
  const headings = questionHeadings(container);
  if (before)
    return (
      headings.filter((h) => !!(h.compareDocumentPosition(before) & Node.DOCUMENT_POSITION_FOLLOWING)).at(-1) ||
      null
    );
  return headings.length === 1 ? headings[0] : null;
}

export function choiceBoundary(el: HTMLInputElement, kind: 'radio' | 'checkbox'): Element | null {
  let ancestor = el.parentElement;
  for (
    let depth = 0;
    ancestor && depth < 6 && ancestor.tagName !== 'BODY' && ancestor.tagName !== 'FORM';
    ancestor = ancestor.parentElement, depth++
  ) {
    const same = ancestor.querySelectorAll(`input[type="${kind}"]`);
    if (same.length < 2 || same.length > 24) continue;
    const first = same[0],
      last = same[same.length - 1];
    const heading = questionHeadingIn(ancestor, first);
    if (!heading) continue;
    if (
      questionHeadings(ancestor).some(
        (h) =>
          first.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING &&
          h.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    )
      continue;
    const otherChoices = ancestor.querySelectorAll(`input[type="${kind === 'radio' ? 'checkbox' : 'radio'}"]`);
    if (otherChoices.length) continue;
    if (heading.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) return ancestor;
  }
  return null;
}

export function auxiliaryChoiceOwner(el: Element): Element | null {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return null;
  if (el instanceof HTMLInputElement && !['text', 'search'].includes(el.type)) return null;
  const wrapping = el.closest('label');
  const nested = wrapping?.querySelector<HTMLInputElement>('input[type="radio"], input[type="checkbox"]');
  if (nested && nested !== el) return nested;
  const ids = [el.id, el.parentElement?.id, el.parentElement?.parentElement?.id].filter(Boolean);
  if (ids.length) {
    const root = el.getRootNode();
    const controls = (root instanceof ShadowRoot ? root : el.ownerDocument).querySelectorAll<HTMLInputElement>(
      'input[type="radio"][aria-controls], input[type="checkbox"][aria-controls], [role="radio"][aria-controls], [role="checkbox"][aria-controls]'
    );
    for (const choice of controls)
      if (
        choice
          .getAttribute('aria-controls')
          ?.split(/\s+/)
          .some((ref) => ids.includes(ref) || rootLookupById(choice, el.ownerDocument, ref)?.contains(el))
      )
        return choice;
  }
  const detail = cleanText(
    el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.labels?.[0]?.textContent
  );
  if (detail && !/\b(other|specify|describe)\b/i.test(detail)) return null;
  for (let box = el.parentElement; box && !box.matches('body,form,main'); box = box.parentElement) {
    const choices = Array.from(
      box.querySelectorAll('input[type="radio"],input[type="checkbox"],[role="radio"],[role="checkbox"]')
    );
    if (!choices.length) continue;
    const others = choices.filter((c) => {
      const name =
        c instanceof HTMLInputElement
          ? optionLabel(c.labels?.[0]?.textContent, c.getAttribute('aria-label'), c.value)
          : ariaOptionText(c);
      return /^(?:other|other option|something else|not listed)(?:\s*\(.*\))?[:\s]*$/i.test(name);
    });
    if (
      others.length === 1 &&
      box.querySelectorAll('input:not([type]),input[type="text"],textarea').length === 1 &&
      !questionHeadings(box).some(
        (h) =>
          !!(others[0].compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          !!(h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
      )
    )
      return others[0];
    break;
  }
  return null;
}

/** Strategy B: structural parent/sibling/card analysis independent of portal registry. */
export function structuralLabelCandidates(
  el: Element,
  doc: Document
): {
  candidates: LabelCandidate[];
  instructions: string;
} {
  const candidates: LabelCandidate[] = [];
  let instructions = '';

  const wrapped = resolveWrapperLabel(el, doc);
  if (wrapped?.label && isUsableLabel(wrapped.label)) {
    candidates.push({
      text: wrapped.label,
      strategy: 'structural-association',
      evidence: `wrapper container (${wrapped.source})`,
      source: wrapped.source,
      score: 84
    });
  }

  // A generic nested wrapper can own a single control without advertising a
  // framework class. Stop before an ancestor containing neighbouring fields.
  let owner: Element | null = el.parentElement;
  for (
    let depth = 0;
    owner && depth < 5 && owner.tagName !== 'BODY' && owner.tagName !== 'FORM';
    owner = owner.parentElement, depth++
  ) {
    if (ownControlCount(owner) !== 1) break;
    const heading = questionHeadingIn(owner);
    if (!heading || !(heading.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    const txt = readCleanHeadingOrLabel(heading);
    if (txt) {
      candidates.push({
        text: txt,
        strategy: 'structural-association',
        evidence: 'single-control ancestor heading',
        source: 'wrapping-label',
        score: 88 - depth * 2
      });
      break;
    }
  }

  // Question card heading inside [role="listitem"], [data-question-id], [data-automation-id*="formField"], etc.
  const card = el.closest(
    '[role="listitem"], [data-question-id], [data-automation-id*="formField"], .question-card, .form-field, .application-question, .form-group, .field, [class*="fieldEntry"]'
  );
  if (card && ownControlCount(card) <= 1) {
    const heading = Array.from(
      card.querySelectorAll(
        '.application-label, [role="heading"], label:not(.w-file-upload-label), legend, .field-label, .question-title, h3, h4, strong'
      )
    ).find(
      (h) =>
        h.closest(
          '[role="listitem"], [data-question-id], [data-automation-id*="formField"], .question-card, .form-field, .application-question, .form-group, .field, [class*="fieldEntry"]'
        ) === card && !h.contains(el)
    );
    if (heading && !heading.contains(el)) {
      const txt = readCleanHeadingOrLabel(heading);
      if (txt && isUsableLabel(txt) && !GENERIC_UPLOAD_BTN_RE.test(txt)) {
        candidates.push({
          text: txt,
          strategy: 'structural-association',
          evidence: `question card heading`,
          source: 'wrapping-label',
          score: /\?$/.test(txt) ? 104 : 82
        });
      }
    }
    const hint = card.querySelector(
      'small, .help, .help-text, [class*="help"], [class*="hint"], [class*="description"], [class*="helper"], .caption'
    );
    if (hint && hint !== el && !hint.contains(el)) {
      instructions = cleanText(hint.textContent, MAX_INSTRUCTIONS_LEN);
    }
  }

  // Inline leading text node inside same <td> / <p> / <div> (e.g. "Username:<br><input>")
  const directParent = el.parentElement;
  if (directParent && ['TD', 'P', 'DIV', 'DD'].includes(directParent.tagName)) {
    const leadParts: string[] = [];
    for (const child of Array.from(directParent.childNodes)) {
      if (child === el || (child instanceof Element && child.contains(el))) break;
      if (child.nodeType === Node.TEXT_NODE) {
        const t = cleanText(child.textContent, Infinity);
        if (t) leadParts.push(t);
      } else if (child instanceof Element && ['B', 'STRONG', 'SPAN', 'EM'].includes(child.tagName)) {
        const t = readCleanHeadingOrLabel(child);
        if (t) leadParts.push(t);
      }
    }
    const inlineTxt = cleanText(leadParts.join(' '), Infinity);
    if (inlineTxt && isUsableLabel(inlineTxt, Infinity) && !GENERIC_UPLOAD_BTN_RE.test(inlineTxt)) {
      candidates.push({
        text: inlineTxt,
        strategy: 'structural-association',
        evidence: `inline text before control in <${directParent.tagName.toLowerCase()}>`,
        source: 'wrapping-label',
        score: 70
      });
    }
  }

  // Table-layout forms (<th> or preceding <td> label cell)
  const cell = el.closest('td, dd');
  if (cell) {
    const prev = cell.previousElementSibling;
    if (prev && ['TH', 'TD', 'DT'].includes(prev.tagName)) {
      const txt = readCleanHeadingOrLabel(prev);
      if (txt && isUsableLabel(txt)) {
        candidates.push({
          text: txt,
          strategy: 'structural-association',
          evidence: `preceding <${prev.tagName.toLowerCase()}> cell`,
          source: 'wrapping-label',
          score: 78
        });
      }
    }
  }

  // Walk up 1..5 wrapper ancestors to find a sibling label/heading owning this control
  let cur: Element | null = el;
  for (let depth = 0; depth < 5 && cur?.parentElement; depth++) {
    const prev = cur.previousElementSibling;
    if (
      prev &&
      ['LABEL', 'SPAN', 'P', 'DIV', 'DT', 'H2', 'H3', 'H4', 'H5', 'STRONG', 'B'].includes(prev.tagName) &&
      !prev.matches('[role="alert"], [role="status"], .alert, .notice, .banner')
    ) {
      const txt = readCleanHeadingOrLabel(prev);
      if (txt && isUsableLabel(txt, Infinity) && !GENERIC_UPLOAD_BTN_RE.test(txt)) {
        candidates.push({
          text: txt,
          strategy: 'structural-association',
          evidence: `previous sibling <${prev.tagName.toLowerCase()}> (depth ${depth + 1})`,
          source: 'wrapping-label',
          score: 76 - depth * 3
        });
        break;
      }
    }
    const parent: Element | null = cur.parentElement;
    if (ownControlCount(parent) > 1 && !(el instanceof HTMLInputElement && el.type === 'file')) break;
    cur = parent;
  }

  // Placeholder / title / humanized name fallback (low score structural hint)
  const placeholder = cleanText(el.getAttribute('placeholder') || el.getAttribute('data-placeholder'));
  if (placeholder && isUsableLabel(placeholder)) {
    candidates.push({
      text: placeholder,
      strategy: 'structural-association',
      evidence: 'placeholder attribute',
      source: 'placeholder',
      score: 52
    });
  }
  const titleAttr = cleanText(el.getAttribute('title'));
  if (titleAttr && isUsableLabel(titleAttr)) {
    candidates.push({
      text: titleAttr,
      strategy: 'structural-association',
      evidence: 'title attribute',
      source: 'attribute',
      score: 50
    });
  }
  const rawAttr = el.getAttribute('name') || el.id || '';
  const humanized = cleanText(rawAttr.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.\-[\]]+/g, ' '));
  // Never invent a user-facing question from generated implementation IDs (e.g. select2-1250-container, file-2023).
  if (humanized && !isGeneratedIdLabel(humanized) && isUsableLabel(humanized) && !/^rec form/i.test(humanized)) {
    candidates.push({
      text: humanized,
      strategy: 'structural-association',
      evidence: `attribute "${rawAttr.slice(0, 40)}"`,
      source: 'attribute',
      score: 36
    });
  }

  return { candidates, instructions };
}

/** Strategy C: geometry-based spatial association using bounding rectangles inside the nearest container. */
export function spatialLabelCandidates(el: Element, win: Window): LabelCandidate[] {
  const cRect = el.getBoundingClientRect();
  if (cRect.width === 0 && cRect.height === 0) return [];

  let scope: Element | null = el.parentElement;
  for (let i = 0; i < 2 && scope?.parentElement && scope.parentElement !== el.ownerDocument.body; i++) {
    if (ownControlCount(scope.parentElement) <= 4) scope = scope.parentElement;
    else break;
  }
  if (!scope) return [];

  const otherControls = Array.from(
    scope.querySelectorAll(
      'input:not([type="hidden"]), textarea, select, [role="listbox"], [role="combobox"], [role="radiogroup"], [contenteditable="true"], [contenteditable=""]'
    )
  ).filter((c) => c !== el && !el.contains(c) && !c.contains(el));

  const claimedByOtherLabel = new Set<string>();
  const myId = el.getAttribute('id');
  for (const oc of otherControls) {
    const lblBy = oc.getAttribute('aria-labelledby');
    if (lblBy) {
      for (const id of lblBy.split(/\s+/)) {
        if (id) claimedByOtherLabel.add(id);
      }
    }
  }

  const nodes = Array.from(scope.querySelectorAll('label, span, p, div, h2, h3, h4, h5, strong, b, th')).slice(
    0,
    80
  );
  const scored: LabelCandidate[] = [];

  for (const node of nodes) {
    if (node === el || node.contains(el) || el.contains(node)) continue;
    if (node.closest('aside, [role=complementary], [hidden], [aria-hidden=true], nav, footer, [role="option"], [role="listbox"], [role="menu"]')) continue;
    if (node.children.length > 3) continue;
    if (node.id && claimedByOtherLabel.has(node.id)) continue;
    const myCard = el.closest(
      '[role="listitem"], [data-question-id], .question-card, .form-field, .application-question'
    );
    if (
      myCard &&
      node.closest('[role="listitem"], [data-question-id], .question-card, .form-field, .application-question') !==
        myCard
    )
      continue;
    if (node.tagName === 'LABEL') {
      const htmlFor = node.getAttribute('for');
      if (htmlFor && htmlFor !== myId) continue;
    }
    const cs = win.getComputedStyle(node);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const txt = readCleanHeadingOrLabel(node);
    if (!txt || txt.length > 140 || !isUsableLabel(txt)) continue;

    const tRect = node.getBoundingClientRect();
    if (tRect.width === 0 || tRect.height === 0) continue;

    // Candidate directly above control
    const verticalGap = cRect.top - tRect.bottom;
    const horizontalAligned =
      Math.abs(tRect.left - cRect.left) <= 80 || (tRect.left <= cRect.right && tRect.right >= cRect.left);
    if (verticalGap >= -6 && verticalGap <= 72 && horizontalAligned) {
      const blocked = otherControls.some((oc) => {
        const r = oc.getBoundingClientRect();
        return (
          r.bottom <= cRect.top + 2 && r.top >= tRect.bottom - 2 && r.left < cRect.right && r.right > cRect.left
        );
      });
      if (!blocked) {
        const distPenalty = Math.round(Math.max(0, verticalGap) / 2);
        scored.push({
          text: txt,
          strategy: 'spatial-association',
          evidence: `text positioned ${Math.round(verticalGap)}px above control`,
          source: 'none',
          score: Math.max(20, 68 - distPenalty)
        });
      }
      continue;
    }

    // Candidate directly to the left of control
    const horizGap = cRect.left - tRect.right;
    const tCenterY = (tRect.top + tRect.bottom) / 2;
    const cCenterY = (cRect.top + cRect.bottom) / 2;
    if (horizGap >= -6 && horizGap <= 180 && Math.abs(tCenterY - cCenterY) <= 28) {
      const blocked = otherControls.some((oc) => {
        const r = oc.getBoundingClientRect();
        return (
          r.right <= cRect.left + 2 && r.left >= tRect.right - 2 && r.top < cRect.bottom && r.bottom > cRect.top
        );
      });
      if (!blocked) {
        const distPenalty = Math.round(Math.max(0, horizGap) / 6);
        scored.push({
          text: txt,
          strategy: 'spatial-association',
          evidence: `text positioned ${Math.round(horizGap)}px left of control`,
          source: 'none',
          score: Math.max(20, 64 - distPenalty)
        });
      }
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, 3);
}

export function consolidateLabels(candidates: LabelCandidate[]): {
  text: string;
  rawText: string;
  source: RawFieldDescriptor['labelSource'];
  strategies: ExtractionStrategy[];
  evidence: string[];
  certainty: ExtractionCertainty;
  uncertainCandidates?: string[];
  duplicatesMerged: number;
} {
  if (!candidates.length) {
    return {
      text: '',
      rawText: '',
      source: 'none',
      strategies: [],
      evidence: ['no associated label found'],
      certainty: 'unresolved',
      duplicatesMerged: 0
    };
  }
  const byNorm = new Map<
    string,
    { best: LabelCandidate; strategies: Set<ExtractionStrategy>; evidence: string[]; count: number }
  >();
  for (const c of candidates) {
    const key = normalizeQuestionText(c.text);
    if (!key) continue;
    const prev = byNorm.get(key);
    if (!prev) {
      byNorm.set(key, { best: c, strategies: new Set([c.strategy]), evidence: [c.evidence], count: 1 });
    } else {
      prev.count++;
      prev.strategies.add(c.strategy);
      if (!prev.evidence.includes(c.evidence)) prev.evidence.push(c.evidence);
      if (c.score > prev.best.score) prev.best = c;
    }
  }
  const ranked = [...byNorm.values()].sort((a, b) => b.best.score - a.best.score);
  const top = ranked[0];
  if (!top) {
    return {
      text: '',
      rawText: '',
      source: 'none',
      strategies: [],
      evidence: ['no usable label text'],
      certainty: 'unresolved',
      duplicatesMerged: 0
    };
  }
  const runnerUp = ranked[1];
  const closeTie = runnerUp && top.best.score - runnerUp.best.score <= 8 && top.best.score < 90;
  const certainty: ExtractionCertainty =
    top.best.score >= 60 && !closeTie ? 'clear' : top.best.score >= 30 ? 'uncertain' : 'unresolved';

  return {
    text: stripTrailingMarkers(top.best.text),
    rawText: top.best.text,
    source: top.best.source,
    strategies: [...top.strategies],
    evidence: top.evidence,
    certainty,
    uncertainCandidates: closeTie ? ranked.slice(1, 3).map((r) => stripTrailingMarkers(r.best.text)) : undefined,
    duplicatesMerged: candidates.length - ranked.length
  };
}

/** Strategy E: text-first fallback for visible application prompts without detected controls. */
export function extractTextFallbackCandidates(
  win: Window,
  roots: Array<Document | ShadowRoot>,
  matchedNorms: Set<string>,
  frameId: number,
  frameUrl: string,
  documentId: string,
  startOrder: number,
  inScope: (el: Element) => boolean
): UniversalQuestion[] {
  const candidates: UniversalQuestion[] = [];
  const seen = new Set<string>(matchedNorms);
  const nodes = qAll(roots, 'p, li, h2, h3, h4, h5, label, dt, div, span');
  let order = startOrder;

  for (const node of nodes) {
    if (candidates.length >= 25) break;
    if (!inScope(node)) continue;
    if (
      node.closest(
        'nav, footer, script, style, noscript, [data-applypilot-indicator], [role="option"], [role="radio"], [role="checkbox"], [role="menu"]'
      )
    )
      continue;
    if (node.querySelector('input, textarea, select, [role="radiogroup"], [role="listbox"], button, a')) continue;
    if (node.children.length > 2) continue;
    if (!isRenderedVisible(node, win)) continue;

    const raw = promptText(node);
    if (!isUsableLabel(raw, Infinity)) continue;
    if (raw.length < 4) continue;
    const isInterrogative = raw.endsWith('?') && raw.length >= 8;
    const hasPromptCue = TEXT_PROMPT_CUE_RE.test(stripTrailingMarkers(raw));
    if (!isInterrogative && !hasPromptCue) continue;
    if (NON_LABEL_UI_RE.test(stripTrailingMarkers(raw))) continue;
    if (SENSITIVE_NAME_RE.test(raw)) continue;

    const norm = normalizeQuestionText(raw);
    if (!norm || seen.has(norm) || [...matchedNorms].some(s => s.length > norm.length && (' ' + s + ' ').includes(' ' + norm + ' '))) continue;
    seen.add(norm);

    candidates.push({
      id: `${documentId}:text:${order}`,
      order: order++,
      originalText: stripTrailingMarkers(raw),
      normalizedText: norm,
      questionType: 'open-prompt',
      options: [],
      required: /\*\s*$|\(\s*required\s*\)/i.test(raw)
        ? 'required'
        : /\(\s*optional\s*\)/i.test(raw)
          ? 'optional'
          : 'unknown',
      instructions: '',
      sectionContext: extractSectionContext(node),
      validation: {},
      limits: extractLimits(node, raw),
      hasControl: false,
      frameId,
      frameUrl,
      documentId,
      strategies: ['text-fallback'],
      evidence: [
        isInterrogative
          ? 'interrogative visible prompt without matched control'
          : 'application prompt cue without matched control'
      ],
      certainty: 'uncertain',
      answerState: 'unknown',
      autofillStatus: 'no-control'
    });
  }
  return candidates;
}
