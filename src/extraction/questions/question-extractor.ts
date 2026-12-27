import { prohibitsAi } from '../../ai/question-policy';
import {
  clearActionAndRegionLocators,
  detectSubmissionOutcome,
  detectValidationIssues,
  discoverApplicationActions,
  discoverApplicationRegions
} from '../../content/application-actions';
import { applicationContext } from '../../content/dom-interaction';
import { observedUpload, uploadRequirements } from '../../content/file-attachment';
import { discoverWidgets, optionLabel, type WidgetAdapter } from '../../content/widget-adapters';
import { classifyField, type DetectedField, type RawFieldDescriptor } from '../../core/questions/field-classifier';
import {
  type ExtractionDiagnostics,
  type ExtractionStrategy,
  type QuestionSubField,
  type RequiredStatus,
  type UniversalExtractionResult,
  type UniversalQuestion
} from '../../core/questions/question-model';
import { screeningBlock } from './prompt-block';
import { inComposedRegion, readCleanHeadingOrLabel } from './document-controls';
import { extractJobContext } from './job-context';

import {
  MAX_OPTIONS,
  rootLookupById,
  PLACEHOLDER_OPTION_RE,
  SENSITIVE_NAME_RE,
  cleanText,
  isExcludedUiControl,
  isGeneratedIdLabel,
  isRenderedVisible,
  isSensitiveControl,
  isUsableLabel,
  normalizeQuestionText,
  qAll,
  stripTrailingMarkers,
  walkDocumentRoots
} from './document-controls';
import {
  answerStateForControl,
  autofillCompat,
  detectRepeatInfo,
  detectRequired,
  extractGroupInstructions,
  extractLimits,
  extractSectionContext,
  extractValidation,
  inferQuestionType,
  isRatingScale
} from './question-attributes';
import {
  LabelCandidate,
  auxiliaryChoiceOwner,
  choiceBoundary,
  consolidateLabels,
  explicitLabelCandidates,
  extractTextFallbackCandidates,
  questionHeadingIn,
  spatialLabelCandidates,
  structuralLabelCandidates
} from './question-labels';
const elementLocators = new Map<string, Element[]>();
const widgetAdapters = new Map<string, WidgetAdapter>();
const weakIds = new WeakMap<Element, { key: string; binding?: string }>();
let nextWeakId = 1;
const docEpoch = crypto.randomUUID().slice(0, 8);

function stableKey(el: Element, label?: string): string {
  // Frameworks reuse a mounted node for different questions. Only keep
  // a binding while both the node and its question remain the same.
  const previous = weakIds.get(el);
  const binding = label === undefined ? undefined : JSON.stringify([
    normalizeQuestionText(label), el.id, el.getAttribute('name'), el.getAttribute('type'),
    el.getAttribute('role'), el.getAttribute('autocomplete')
  ]);
  if (previous && (binding === undefined || previous.binding === binding)) return previous.key;
  const key = docEpoch + ':' + nextWeakId++;
  weakIds.set(el, { key, binding });
  return key;
}

/** Exposes separate in-memory DOM locators for optional autofill without serializing nodes. */
export function getUniversalLocators(): {
  elements: Map<string, Element[]>;
  adapters: Map<string, WidgetAdapter>;
} {
  return { elements: elementLocators, adapters: widgetAdapters };
}

export function clearUniversalLocators(): void {
  elementLocators.clear();
  widgetAdapters.clear();
  clearActionAndRegionLocators();
}

export interface UniversalExtractOptions {
  sessionId?: string;
  frameId?: number;
  scanMode?: 'full' | 'incremental';
  incrementalRescans?: number;
  preferredRegionId?: string;
  checkSubmission?: boolean;
  submissionBaseline?: ReadonlySet<string>;
}

/**
 * Pure, read-only, framework-independent universal question extractor.
 * Never filters out questions based on portal recognition or autofill support.
 */
export function extractUniversalDocument(
  doc: Document,
  opts: UniversalExtractOptions = {}
): UniversalExtractionResult {
  const start = performance.now();
  const win = doc.defaultView || window;
  const frameId = opts.frameId ?? 0;
  const frameUrl = doc.location?.href || '';
  const documentId = `${docEpoch}-f${frameId}`;
  const sessionId = opts.sessionId || `${documentId}-${Date.now()}`;

  clearUniversalLocators();
  const { roots, shadowRootsTraversed, inaccessibleComponents } = walkDocumentRoots(doc);
  const {
    activeRegion,
    regions,
    activeElement: activeRegionEl
  } = discoverApplicationRegions(doc, win, roots, opts.preferredRegionId);
  const isInActiveRegion = (el: Element): boolean => {
    if (!activeRegionEl) return true;
    return inComposedRegion(activeRegionEl, el);
  };
  const strategiesUsed = new Set<ExtractionStrategy>();
  const limitations: string[] = ['Closed shadow roots are inaccessible. Check embedded controls manually.'];
  let duplicatesMerged = 0;
  let sensitiveControlsExcluded = 0;
  const sensitiveMeta: Array<{ label: string; kind: 'password' | 'verification' }> = [];
  let nativeControlsDiscovered = 0;
  let customControlsDiscovered = 0;

  const forms = qAll(roots, 'form');
  const claimed = new Set<Element>();
  const rawRecords: Array<{
    anchor: Element;
    targets: Element[];
    question: UniversalQuestion;
    detected?: DetectedField;
  }> = [];

  // Helper for recording questions cleanly.
  const pushRecord = (anchor: Element, targets: Element[], q: UniversalQuestion, detected?: DetectedField) => {
    rawRecords.push({ anchor, targets, question: q, detected });
    if (q.controlKey) {
      elementLocators.set(q.controlKey, targets);
      if (q.widgetAdapter) widgetAdapters.set(q.controlKey, q.widgetAdapter);
    }
    for (const s of q.strategies) strategiesUsed.add(s);
  };

  // --- Matrix / Grid Detection (part of Strategy D) ---
  try {
    for (const table of qAll(roots, 'table, [role="grid"]')) {
      if (!isInActiveRegion(table) || !isRenderedVisible(table, win)) continue;
      const rows = Array.from(table.querySelectorAll('tr, [role="row"]'));
      if (rows.length < 3) continue;
      const headerCells = Array.from(rows[0].querySelectorAll('th, [role="columnheader"], td')).slice(1);
      const colHeaders = headerCells.map((c) => cleanText(c.textContent, 60)).filter(Boolean);
      if (colHeaders.length < 2) continue;

      const matrixSubs: QuestionSubField[] = [];
      const allMatrixTargets: Element[] = [];
      const rowAnswered: boolean[] = [];
      const rowAnswers: string[] = [];
      for (const row of rows.slice(1)) {
        const radios = Array.from(
          row.querySelectorAll('input[type="radio"], [role="radio"], input[type="checkbox"], [role="checkbox"]')
        );
        if (radios.length < 2) continue;
        const rowHead = row.querySelector('th, [role="rowheader"], td');
        const rowLabel = cleanText(rowHead?.textContent, 120);
        if (!rowLabel) continue;
        const isCheckbox =
          radios[0].getAttribute('role') === 'checkbox' ||
          (radios[0] instanceof HTMLInputElement && radios[0].type === 'checkbox');
        const selected = radios.filter(
          (r) => (r instanceof HTMLInputElement && r.checked) || r.getAttribute('aria-checked') === 'true'
        );
        rowAnswered.push(selected.length > 0);
        const selectedLabels = selected.map((r) => {
          const index = radios.indexOf(r);
          return (
            colHeaders[index] ||
            cleanText(
              r.getAttribute('aria-label') || (r instanceof HTMLInputElement ? r.value : r.textContent),
              80
            )
          );
        });
        if (selectedLabels.length) rowAnswers.push(`${rowLabel}: ${selectedLabels.join(', ')}`);
        matrixSubs.push({
          label: rowLabel,
          questionType: isCheckbox ? 'checkbox-group' : 'radio',
          options: colHeaders,
          required: radios.some(
            (r) => (r instanceof HTMLInputElement && r.required) || r.getAttribute('aria-required') === 'true'
          )
            ? 'required'
            : 'unknown',
          currentValue: selectedLabels.join(', ') || undefined
        });
        for (const r of radios) {
          allMatrixTargets.push(r);
        }
      }
      if (matrixSubs.length >= 2) {
        for (const r of allMatrixTargets) claimed.add(r);
        const key = stableKey(table);
        const exp = explicitLabelCandidates(table, doc);
        const str = structuralLabelCandidates(table, doc);
        const cons = consolidateLabels([...exp.candidates, ...str.candidates]);
        duplicatesMerged += cons.duplicatesMerged;
        customControlsDiscovered += matrixSubs.length;
        const caption = cleanText(table.querySelector('caption')?.textContent, 120);
        const label = caption || cons.text || 'Matrix question';
        pushRecord(table, allMatrixTargets, {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: label,
          normalizedText: normalizeQuestionText(label),
          questionType: 'matrix',
          options: colHeaders,
          required: matrixSubs.some((s) => s.required === 'required') ? 'required' : 'unknown',
          instructions: exp.instructions || str.instructions,
          sectionContext: extractSectionContext(table),
          validation: {},
          limits: {},
          hasControl: true,
          controlTag: table.tagName.toLowerCase(),
          controlKey: key,
          frameId,
          frameUrl,
          documentId,
          strategies: [...new Set<ExtractionStrategy>(['grouped-extraction', ...cons.strategies])],
          evidence: [...cons.evidence, `matrix with ${matrixSubs.length} rows × ${colHeaders.length} columns`],
          certainty: cons.text ? 'clear' : 'uncertain',
          answerState: rowAnswered.every(Boolean) ? 'has-value' : 'empty',
          currentValue: rowAnswers.join('; ') || undefined,
          autofillStatus: 'manual-copy',
          subFields: matrixSubs
        });
      }
    }
  } catch (e) {
    limitations.push(`Matrix extraction skipped: ${e instanceof Error ? e.message : String(e)}`);
  }

  const auxiliaryOwners = new Map<HTMLInputElement | HTMLTextAreaElement, Element>();
  for (const candidate of qAll(roots, 'input:not([type]), input[type="text"], input[type="search"], textarea')) {
    const owner = auxiliaryChoiceOwner(candidate);
    if (
      owner &&
      (candidate instanceof HTMLInputElement || candidate instanceof HTMLTextAreaElement) &&
      !isSensitiveControl(candidate)
    )
      auxiliaryOwners.set(candidate, owner);
  }
  // --- Strategy D: Widget & ARIA Groups (domain-independent!) ---
  try {
    const widgetDiscovery = discoverWidgets(doc, win, forms, isRenderedVisible, (el, d) => {
      const e = explicitLabelCandidates(el, d);
      const s = structuralLabelCandidates(el, d);
      const sp = spatialLabelCandidates(el, win);
      const cons = consolidateLabels([...e.candidates, ...s.candidates, ...sp]);
      return { label: cons.text, source: cons.source };
    });
    for (const c of widgetDiscovery.claimedElements) claimed.add(c);

    for (const w of widgetDiscovery.widgets) {
      if (isSensitiveControl(w.element)) {
        sensitiveControlsExcluded++;
        continue;
      }
      if (!isInActiveRegion(w.element)) continue;
      const exp = explicitLabelCandidates(w.element, doc);
      const str = structuralLabelCandidates(w.element, doc);
      const sp = spatialLabelCandidates(w.element, win);
      const seed: LabelCandidate[] =
        w.label && isUsableLabel(w.label)
          ? [
              {
                text: w.label,
                strategy:
                  w.labelSource === 'aria-labelledby' || w.labelSource === 'aria-label'
                    ? 'explicit-association'
                    : 'structural-association',
                evidence: `widget ${w.labelSource}`,
                source: w.labelSource,
                score: 85
              }
            ]
          : [];
      const grouped = w.adapter === 'aria-radiogroup' || w.adapter === 'aria-checkbox-group';
      const card = w.element.closest('[role="listitem"],fieldset,[data-question-id]') || w.element;
      const heading = grouped ? questionHeadingIn(card, w.targets[0]) : null;
      if (heading)
        seed.unshift({
          text: readCleanHeadingOrLabel(heading),
          strategy: 'grouped-extraction',
          source: 'wrapping-label',
          score: 115,
          evidence: 'Shared choice heading'
        });
      const cons = consolidateLabels([...seed, ...exp.candidates, ...str.candidates, ...sp]);
      if (cons.text && SENSITIVE_NAME_RE.test(cons.text)) {
        sensitiveControlsExcluded++;
        continue;
      }
      customControlsDiscovered++;
      duplicatesMerged += cons.duplicatesMerged;

      const options = (w.options || [])
        .map((o) => optionLabel(o))
        .filter((o) => o && !PLACEHOLDER_OPTION_RE.test(o))
        .slice(0, MAX_OPTIONS);
      const qType = inferQuestionType(w.tag, w.type, w.role, options, w.adapter, false);
      const instructions =
        exp.instructions || (grouped && extractGroupInstructions(card, w.targets)) || str.instructions;
      const limits = extractLimits(w.element, cons.text + ' ' + instructions);
      const req =
        w.required || card.getAttribute('aria-required') === 'true'
          ? 'required'
          : detectRequired(w.element, card, cons.rawText || w.label, instructions);
      const ans = answerStateForControl(w.element, w.targets, w.adapter);
      const details = [...auxiliaryOwners].filter(([, owner]) => w.targets.includes(owner));
      for (const [aux, owner] of details)
        if (owner.getAttribute('aria-checked') === 'true') {
          if (aux.value.trim()) ans.currentValue += ' — ' + aux.value.trim();
          else ans.state = 'empty';
        }
      const repeat = detectRepeatInfo(w.element, doc);
      const key = stableKey(w.element, cons.text || w.label);

      const rawDesc: RawFieldDescriptor = {
        key,
        tag: w.tag,
        type: w.type,
        role: w.role,
        label: cons.text || w.label,
        labelSource: cons.source,
        name: w.name,
        id: w.id,
        autocomplete: '',
        placeholder: '',
        required: req === 'required',
        multiple: w.multiple,
        limits,
        instructions,
        options,
        currentValue: ans.currentValue,
        existingValue: ans.state === 'has-value',
        isCustomWidget: !!w.isCustomWidget,
        widgetAdapter: w.adapter,
        formIndex: w.formIndex
      };
      const detected = classifyField(rawDesc);

      pushRecord(
        w.element,
        w.targets,
        {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: cons.text || w.label || 'Unlabeled field',
          normalizedText: normalizeQuestionText(cons.text || w.label),
          questionType: qType,
          options,
          required: req,
          multiple: w.multiple,
          isConsent: detected.canonical === 'consent' || undefined,
          instructions,
          sectionContext: extractSectionContext(w.element),
          validation: {},
          limits,
          subFields: details.length
            ? details.map(([aux]) => ({
                label: optionLabel(aux.getAttribute('aria-label'), aux.placeholder) || 'Other response',
                questionType: 'text',
                controlKey: stableKey(aux),
                required: aux.required ? 'required' : 'optional',
                currentValue: aux.value || undefined
              }))
            : undefined,
          hasControl: true,
          controlTag: w.tag,
          controlType: w.type,
          controlRole: w.role,
          controlKey: key,
          widgetAdapter: w.adapter,
          frameId,
          frameUrl,
          documentId,
          strategies: [
            ...new Set<ExtractionStrategy>([
              ...(w.targets.length > 1 ||
              qType === 'rating-scale' ||
              qType === 'radio' ||
              qType === 'checkbox-group'
                ? ['grouped-extraction' as const]
                : []),
              ...cons.strategies
            ])
          ],
          evidence: cons.evidence,
          certainty: cons.text
            ? cons.certainty
            : detected.status === 'recognized' && detected.reason.startsWith('autocomplete="')
              ? 'clear'
              : 'unresolved',
          ...(qType === 'file' ? { uploadStage: observedUpload(w.element) } : {}),
          answerState: ans.state,
          currentValue: ans.currentValue,
          autofillStatus: autofillCompat(qType, true, w.adapter, !!w.isCustomWidget),
          isRepeatedGroup: repeat.isRepeated || undefined,
          repeatIndex: repeat.repeatIndex,
          canonical: detected.canonical,
          uncertainCandidates: cons.uncertainCandidates
        },
        detected
      );
    }
  } catch (e) {
    limitations.push(`Widget extraction partial: ${e instanceof Error ? e.message : String(e)}`);
  }

  // --- Strategy D (cont.): ARIA toggle-button groups (e.g. Yes/No <button aria-pressed>) ---
  try {
    for (const grp of qAll(roots, '[role="group"]')) {
      if (!isRenderedVisible(grp, win)) continue;
      const hasVisibleNative = Array.from(
        grp.querySelectorAll('input:not([type="hidden"]), textarea, select, [role="radio"], [role="checkbox"]')
      ).some((c) => isRenderedVisible(c, win));
      if (hasVisibleNative) continue;
      const buttons = Array.from(grp.querySelectorAll('button')).filter(
        (b) => isRenderedVisible(b, win) && b.hasAttribute('aria-pressed')
      );
      if (buttons.length < 2 || buttons.length > 8) continue;
      const options = buttons.map((b) => cleanText(b.textContent, 80)).filter(Boolean);
      if (options.length < 2) continue;

      const exp = explicitLabelCandidates(grp, doc);
      const str = structuralLabelCandidates(grp, doc);
      const sp = spatialLabelCandidates(grp, win);
      const cons = consolidateLabels([...exp.candidates, ...str.candidates, ...sp]);
      if (cons.text && SENSITIVE_NAME_RE.test(cons.text)) {
        sensitiveControlsExcluded++;
        continue;
      }
      duplicatesMerged += cons.duplicatesMerged;
      customControlsDiscovered++;
      const selected = buttons.find((b) => b.getAttribute('aria-pressed') === 'true');
      const key = stableKey(grp);
      const instructions = exp.instructions || str.instructions || extractGroupInstructions(grp, buttons);
      const req = detectRequired(
        grp,
        grp.closest('[class*="fieldEntry"], .question-card, .application-question, fieldset'),
        cons.rawText,
        instructions
      );

      pushRecord(grp, buttons, {
        id: `${documentId}:${key}`,
        order: rawRecords.length,
        originalText: cons.text || 'Unresolved toggle group',
        normalizedText: normalizeQuestionText(cons.text),
        questionType: isRatingScale(options) ? 'rating-scale' : 'radio',
        options,
        required: req,
        instructions,
        sectionContext: extractSectionContext(grp),
        validation: {},
        limits: {},
        hasControl: true,
        controlTag: grp.tagName.toLowerCase(),
        controlRole: 'group',
        controlKey: key,
        frameId,
        frameUrl,
        documentId,
        strategies: [...new Set<ExtractionStrategy>(['grouped-extraction', ...cons.strategies])],
        evidence: [...cons.evidence, `toggle button group (${buttons.length} aria-pressed buttons)`],
        certainty: cons.text ? cons.certainty : 'unresolved',
        answerState: selected ? 'has-value' : 'empty',
        currentValue: selected ? cleanText(selected.textContent, 80) : undefined,
        autofillStatus: 'manual-copy',
        uncertainCandidates: cons.uncertainCandidates
      });
    }
  } catch (e) {
    limitations.push(`Toggle-group extraction partial: ${e instanceof Error ? e.message : String(e)}`);
  }

  // --- Native & Remaining Custom Controls (Strategies A, B, C, D) ---
  const controlSelector =
    'input, textarea, select, [role="combobox"], [role="listbox"], [role="textbox"], [role="spinbutton"], [contenteditable="true"], [contenteditable=""]';
  const radioGroups = new Map<
    string,
    { inputs: HTMLInputElement[]; container: Element | null; formIndex: number }
  >();
  const checkboxGroups = new Map<string, { inputs: HTMLInputElement[]; container: Element; formIndex: number }>();

  try {
    for (const el of qAll(roots, controlSelector)) {
      if (claimed.has(el)) continue;
      if (auxiliaryOwners.has(el as HTMLInputElement)) continue;
      if (isExcludedUiControl(el)) continue;
      if (isSensitiveControl(el)) {
        sensitiveControlsExcluded++;
        if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'password' && isRenderedVisible(el, win)) {
          const lbl = cleanText(explicitLabelCandidates(el, doc).candidates[0]?.text || 'Password', 80);
          sensitiveMeta.push({
            label: isGeneratedIdLabel(lbl) ? 'Password' : stripTrailingMarkers(lbl),
            kind: 'password'
          });
        } else if (
          el.closest('rec-captcha-component, .g-recaptcha, .h-captcha, .cf-turnstile') &&
          isRenderedVisible(el, win)
        ) {
          if (!sensitiveMeta.some((m) => m.kind === 'verification')) {
            sensitiveMeta.push({ label: 'Verification check', kind: 'verification' });
          }
        }
        continue;
      }
      if (el instanceof HTMLInputElement && el.disabled) continue;
      if (el instanceof HTMLTextAreaElement && el.disabled) continue;
      if (el instanceof HTMLSelectElement && el.disabled) continue;
      if (!isRenderedVisible(el, win)) continue;
      if (!isInActiveRegion(el)) continue;

      const isNative =
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
      if (isNative) nativeControlsDiscovered++;
      else customControlsDiscovered++;

      const form = el.closest('form');
      const formIndex = form ? forms.indexOf(form) : -1;

      if (
        el instanceof HTMLInputElement &&
        el.type.toLowerCase() === 'radio' &&
        (el.name || choiceBoundary(el, 'radio'))
      ) {
        const boundary = choiceBoundary(el, 'radio');
        const gKey = boundary ? `boundary:${stableKey(boundary)}` : `name:${formIndex}:${el.name}`;
        const prev = radioGroups.get(gKey);
        if (prev) prev.inputs.push(el);
        else radioGroups.set(gKey, { inputs: [el], container: boundary, formIndex });
        continue;
      }

      if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'checkbox') {
        const boundary = choiceBoundary(el, 'checkbox');
        if (boundary) {
          const gKey = `boundary:${stableKey(boundary)}`;
          const prev = checkboxGroups.get(gKey);
          if (prev) prev.inputs.push(el);
          else checkboxGroups.set(gKey, { inputs: [el], container: boundary, formIndex });
          continue;
        }
        if (el.name) {
          const scopeRoot = form || doc;
          const sameName = scopeRoot.querySelectorAll(`input[type="checkbox"][name="${CSS.escape(el.name)}"]`);
          if (sameName.length >= 2) {
            const gKey = `name:${formIndex}:${el.name}`;
            const prev = checkboxGroups.get(gKey);
            if (prev) prev.inputs.push(el);
            else {
              let common: Element = el.parentElement || el;
              while (
                common.parentElement &&
                common.parentElement !== doc.body &&
                common.querySelectorAll(`input[type="checkbox"][name="${CSS.escape(el.name)}"]`).length <
                  sameName.length
              ) {
                common = common.parentElement;
              }
              checkboxGroups.set(gKey, { inputs: [el], container: common, formIndex });
            }
            continue;
          }
        }
        const fs = el.closest(
          'fieldset, [role="group"], [role="listitem"], [id*="Wrapper"], .form-group, li.application-question, [data-question-id], td'
        );
        if (fs && fs.querySelectorAll('input[type="checkbox"]').length >= 2) {
          const otherControls = Array.from(
            fs.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"]), textarea, select')
          ).filter((c) => !auxiliaryOwners.has(c as HTMLInputElement));
          if (otherControls.length === 0) {
            const gKey = stableKey(fs);
            const prev = checkboxGroups.get(gKey);
            if (prev) prev.inputs.push(el);
            else checkboxGroups.set(gKey, { inputs: [el], container: fs, formIndex });
            continue;
          }
        }
        // Fallback: climb up to a nearest wrapper that owns >= 2 checkboxes, no unrelated inputs, and a shared heading.
        let anc = el.parentElement;
        let groupedAnc: Element | null = null;
        for (
          let depth = 0;
          depth < 3 &&
          anc &&
          anc !== doc.body &&
          anc.tagName !== 'FORM' &&
          anc.tagName !== 'MAIN' &&
          anc.tagName !== 'DIALOG';
          depth++, anc = anc.parentElement
        ) {
          const cbs = anc.querySelectorAll('input[type="checkbox"]');
          if (cbs.length >= 2) {
            const otherControls = Array.from(
              anc.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"]), textarea, select')
            ).filter((c) => !auxiliaryOwners.has(c as HTMLInputElement));
            if (otherControls.length === 0 && questionHeadingIn(anc, el)) {
              groupedAnc = anc;
            }
            break;
          }
        }
        if (groupedAnc) {
          const gKey = `anc:${stableKey(groupedAnc)}`;
          const prev = checkboxGroups.get(gKey);
          if (prev) prev.inputs.push(el);
          else checkboxGroups.set(gKey, { inputs: [el], container: groupedAnc, formIndex });
          continue;
        }
      }

      const tag = el.tagName.toLowerCase();
      const type = el instanceof HTMLInputElement ? (el.type || 'text').toLowerCase() : tag;
      const role = el.getAttribute('role') || undefined;
      const isCE = el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === '';
      let adapter: WidgetAdapter | undefined;
      if (el instanceof HTMLInputElement && el.closest('lyte-autocomplete')) adapter = 'zoho-autocomplete';
      else if (el instanceof HTMLInputElement && el.closest('rec-skills-component, skills-tag'))
        adapter = 'zoho-skills';
      else if (
        role === 'combobox' &&
        !el.closest('.select2-container, lyte-dropdown') &&
        (el.hasAttribute('aria-controls') || el.hasAttribute('aria-owns'))
      ) {
        adapter = 'generic-combobox';
      } else if (isCE) {
        adapter = 'contenteditable';
      }

      const isCustomUnadapted = !adapter && !isNative && (!!role || isCE);
      const exp = explicitLabelCandidates(el, doc);
      const str = structuralLabelCandidates(el, doc);
      const sp = spatialLabelCandidates(el, win);
      const instructions = [...new Set([exp.instructions, str.instructions].filter(Boolean))].join(' ');
      const block = screeningBlock(el, exp.candidates, instructions);
      if (block) str.candidates.unshift(block);
      const cons = consolidateLabels([...exp.candidates, ...str.candidates, ...sp]);
      // Re-check resolved label text so payment/SSN/secret fields are excluded even with obfuscated attributes.
      if (cons.text && SENSITIVE_NAME_RE.test(cons.text)) {
        sensitiveControlsExcluded++;
        continue;
      }
      duplicatesMerged += cons.duplicatesMerged;

      const menuId = el.getAttribute('aria-controls') || el.getAttribute('aria-owns');
      const menu = adapter === 'generic-combobox' && menuId ? rootLookupById(el, doc, menuId) : null;
      const options =
        menu ? Array.from(menu.querySelectorAll('[role="option"]:not([aria-disabled=true]), li:not([role]):not([aria-disabled=true])'))
          .map(o => cleanText(o.getAttribute('aria-label') || o.textContent, Infinity))
          .filter(o => o && !PLACEHOLDER_OPTION_RE.test(o)).slice(0, MAX_OPTIONS) :
        el instanceof HTMLSelectElement
          ? Array.from(el.options)
              .filter((o) => !o.disabled && o.value.trim() !== '')
              .map((o) => optionLabel(o.textContent, o.value))
              .filter((t) => t && !PLACEHOLDER_OPTION_RE.test(t))
              .slice(0, MAX_OPTIONS)
          : [];
      const isMultiple = el instanceof HTMLSelectElement ? el.multiple : false;
      const req = detectRequired(
        el,
        el.closest('.crc-form-row, .form-group, [role="listitem"], fieldset'),
        cons.rawText,
        instructions
      );
      const qType = inferQuestionType(tag, type, role, options, adapter, isCE);
      const ans = answerStateForControl(el, [el], adapter);
      const repeat = detectRepeatInfo(el, doc);
      const key = stableKey(el, [cons.text || el.getAttribute('placeholder'), instructions].filter(Boolean).join(' '));
      const fieldLimits = extractLimits(el, `${cons.text} ${instructions}`);

      const upload = type === 'file' ? uploadRequirements(el) : undefined;
      const rawDesc: RawFieldDescriptor = {
        key,
        tag,
        type: adapter === 'generic-combobox' && el.matches('button[type=button]') ? 'select' : type,
        role,
        label: cons.text,
        labelSource: cons.source,
        name: el.getAttribute('name') || '',
        id: el.id || '',
        autocomplete: el.getAttribute('autocomplete') || '',
        placeholder: el.getAttribute('placeholder') || '',
        required: req === 'required',
        multiple: isMultiple || undefined,
        accept: upload?.accept,
        maxFileBytes: upload?.maxFileBytes,
        sectionContext: extractSectionContext(el),
        pattern: el instanceof HTMLInputElement ? el.pattern : undefined,
        maxLength:
          (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.maxLength > 0
            ? el.maxLength
            : undefined,
        options: options.length ? options : undefined,
        instructions: instructions || undefined,
        limits: Object.keys(fieldLimits).length ? fieldLimits : undefined,
        currentValue: ans.currentValue,
        existingValue: ans.state === 'has-value',
        isCustomWidget: isCustomUnadapted,
        widgetAdapter: adapter,
        formIndex
      };
      const root = el.getRootNode() as Document | ShadowRoot;
      const duplicate = el.id && root.querySelectorAll('#' + CSS.escape(el.id)).length > 1 &&
        root.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      const conflicting = duplicate || el.closest('label')?.parentElement?.closest('label') ||
        (el.id && root.querySelectorAll('label[for="' + CSS.escape(el.id) + '"]').length > 1);
      if (conflicting) {
        cons.certainty = 'unresolved';
        cons.evidence.push('Ambiguous label or duplicate control ID');
      }
      const detected = classifyField(rawDesc);

      pushRecord(
        el,
        [el],
        {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: cons.text || 'Unlabeled field',
          normalizedText: normalizeQuestionText(cons.text),
          questionType: qType,
          options,
          required: req,
          multiple: isMultiple || undefined,
          isConsent: detected.canonical === 'consent' || undefined,
          instructions,
          sectionContext: extractSectionContext(el),
          validation: extractValidation(el),
          limits: extractLimits(el, `${cons.text} ${instructions}`),
          hasControl: true,
          controlTag: tag,
          controlType: type,
          controlRole: role,
          controlKey: key,
          widgetAdapter: adapter,
          frameId,
          frameUrl,
          documentId,
          strategies: cons.strategies,
          evidence: cons.evidence,
          certainty: cons.text
            ? cons.certainty
            : detected.status === 'recognized' && detected.reason.startsWith('autocomplete="')
              ? 'clear'
              : 'unresolved',
          ...(qType === 'file' ? { uploadStage: observedUpload(el) } : {}),
          answerState: ans.state,
          currentValue: ans.currentValue,
          autofillStatus: autofillCompat(qType, true, adapter, isCustomUnadapted),
          isRepeatedGroup: repeat.isRepeated || undefined,
          repeatIndex: repeat.repeatIndex,
          canonical: detected.canonical,
          uncertainCandidates: cons.uncertainCandidates
        },
        detected
      );
    }

    // Native radio groups
    for (const [, group] of radioGroups) {
      const first = group.inputs[0];
      const fs = group.container || first.closest('fieldset, [role="group"]');
      const heading = fs ? questionHeadingIn(fs, first) : null;
      const headingText = heading ? readCleanHeadingOrLabel(heading) : '';
      const exp = fs ? explicitLabelCandidates(fs, doc) : { candidates: [], instructions: '' };
      const str = structuralLabelCandidates(fs || first, doc);
      const sp = spatialLabelCandidates(fs || first, win);
      const seed: LabelCandidate[] = headingText
        ? [
            {
              text: headingText,
              strategy: 'grouped-extraction',
              evidence: 'shared question heading',
              source: heading?.tagName === 'LEGEND' ? 'legend' : 'wrapping-label',
              score: 104
            }
          ]
        : [];
      const cons = consolidateLabels([...seed, ...exp.candidates, ...str.candidates, ...sp]);
      duplicatesMerged += cons.duplicatesMerged;

      const options = group.inputs
        .map((inp) => {
          const e = explicitLabelCandidates(inp, doc);
          return optionLabel(e.candidates[0]?.text, inp.labels?.[0]?.textContent, inp.value);
        })
        .filter(Boolean);
      const groupLabel =
        cons.text && !options.some((o) => normalizeQuestionText(o) === normalizeQuestionText(cons.text))
          ? cons.text
          : '';
      if (groupLabel && SENSITIVE_NAME_RE.test(groupLabel)) {
        sensitiveControlsExcluded += group.inputs.length;
        continue;
      }
      const qType = isRatingScale(options) ? 'rating-scale' : 'radio';
      const instructions = exp.instructions || str.instructions || extractGroupInstructions(fs, group.inputs);
      const radioLimits = extractLimits(fs || first, `${groupLabel} ${instructions}`);
      const req: RequiredStatus = group.inputs.some(
        (inp) => inp.required || inp.getAttribute('aria-required') === 'true'
      )
        ? 'required'
        : detectRequired(first, fs, cons.rawText, instructions);
      const checked = group.inputs.find((inp) => inp.checked);
      const auxiliaries = [...auxiliaryOwners].filter(([, owner]) => group.inputs.some((inp) => inp === owner));
      const checkedBaseLabel = checked
        ? optionLabel(
            explicitLabelCandidates(checked, doc).candidates[0]?.text,
            checked.labels?.[0]?.textContent,
            checked.value
          )
        : undefined;
      const checkedAuxEntry = checked ? auxiliaries.find(([, owner]) => owner === checked) : undefined;
      const checkedAuxText = checkedAuxEntry
        ? cleanText((checkedAuxEntry[0] as HTMLInputElement | HTMLTextAreaElement).value, 200)
        : '';
      const checkedLabel = checkedBaseLabel
        ? checkedAuxText
          ? `${checkedBaseLabel}: ${checkedAuxText}`
          : checkedBaseLabel
        : undefined;
      const key = stableKey(first, groupLabel);
      const subFields: QuestionSubField[] = auxiliaries.map(([aux]) => ({
        label:
          cleanText(aux.getAttribute('aria-label') || aux.getAttribute('placeholder')) || 'Additional response',
        questionType: aux instanceof HTMLTextAreaElement ? 'textarea' : 'text',
        controlKey: stableKey(aux),
        required: aux.hasAttribute('required') ? 'required' : 'optional',
        currentValue: (aux as HTMLInputElement | HTMLTextAreaElement).value || undefined
      }));
      const awaitingAux =
        !!checked &&
        auxiliaries.some(
          ([aux, owner]) =>
            owner === checked &&
            (aux.required || checkedBaseLabel === 'Other') &&
            !(aux as HTMLInputElement | HTMLTextAreaElement).value.trim()
        );
      const rawDesc: RawFieldDescriptor = {
        key,
        tag: 'input',
        type: 'radio',
        label: groupLabel,
        labelSource: cons.source,
        name: first.name,
        id: first.id || '',
        autocomplete: '',
        placeholder: '',
        required: req === 'required',
        options,
        instructions: instructions || undefined,
        limits: Object.keys(radioLimits).length ? radioLimits : undefined,
        currentValue: checkedLabel,
        existingValue: !!checked,
        isCustomWidget: false,
        formIndex: group.formIndex
      };
      const detected = classifyField(rawDesc);

      pushRecord(
        fs || first,
        [...group.inputs, ...auxiliaries.map(([aux]) => aux)],
        {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: groupLabel || 'Question text unavailable',
          normalizedText: normalizeQuestionText(groupLabel),
          questionType: qType,
          options,
          required: req,
          instructions,
          sectionContext: extractSectionContext(first),
          validation: {},
          limits: radioLimits,
          hasControl: true,
          controlTag: 'input',
          controlType: 'radio',
          controlKey: key,
          frameId,
          frameUrl,
          documentId,
          strategies: [...new Set<ExtractionStrategy>(['grouped-extraction', ...cons.strategies])],
          evidence: cons.evidence,
          certainty: groupLabel ? cons.certainty : 'unresolved',
          answerState: checked && !awaitingAux ? 'has-value' : 'empty',
          currentValue: checkedLabel,
          autofillStatus: 'supported',
          subFields: subFields.length ? subFields : undefined,
          canonical: detected.canonical,
          uncertainCandidates: cons.uncertainCandidates
        },
        detected
      );
    }

    // Native multi-checkbox groups inside <fieldset> / [role="group"]
    for (const [, group] of checkboxGroups) {
      const { inputs, container } = group;
      const heading = questionHeadingIn(container, inputs[0]);
      const headingText = heading ? readCleanHeadingOrLabel(heading) : '';
      const exp = explicitLabelCandidates(container, doc);
      const str = structuralLabelCandidates(container, doc);
      const seed: LabelCandidate[] = headingText
        ? [
            {
              text: headingText,
              strategy: 'grouped-extraction',
              evidence: 'shared question heading',
              source: heading?.tagName === 'LEGEND' ? 'legend' : 'wrapping-label',
              score: 104
            }
          ]
        : [];
      const cons = consolidateLabels([...seed, ...exp.candidates, ...str.candidates]);
      duplicatesMerged += cons.duplicatesMerged;

      const options = inputs
        .map((inp) =>
          optionLabel(
            explicitLabelCandidates(inp, doc).candidates[0]?.text,
            inp.labels?.[0]?.textContent,
            inp.value
          )
        )
        .filter(Boolean);
      const auxiliaries = [...auxiliaryOwners].filter(([, owner]) => inputs.some((inp) => inp === owner));
      const checked = inputs
        .filter((inp) => inp.checked)
        .map((inp) => {
          const base = optionLabel(
            explicitLabelCandidates(inp, doc).candidates[0]?.text,
            inp.labels?.[0]?.textContent,
            inp.value
          );
          const auxEntry = auxiliaries.find(([, owner]) => owner === inp);
          const auxVal = auxEntry
            ? cleanText((auxEntry[0] as HTMLInputElement | HTMLTextAreaElement).value, 200)
            : '';
          return auxVal ? `${base}: ${auxVal}` : base;
        });
      const awaitingAux = auxiliaries.some(
        ([aux, owner]) =>
          owner instanceof HTMLInputElement &&
          owner.checked &&
          (aux.required || /other/i.test(owner.value)) &&
          !(aux as HTMLInputElement | HTMLTextAreaElement).value.trim()
      );
      const key = stableKey(container);

      let containerLead: LabelCandidate[] = [];
      if (['TD', 'DIV', 'P', 'DD'].includes(container.tagName)) {
        const leadParts: string[] = [];
        for (const child of Array.from(container.childNodes)) {
          if (child instanceof Element && (child.matches('input, label, br') || child.querySelector('input'))) {
            if (child.tagName === 'BR') continue;
            break;
          }
          if (child.nodeType === Node.TEXT_NODE) {
            const t = cleanText(child.textContent, 120);
            if (t) leadParts.push(t);
          }
        }
        const leadTxt = cleanText(leadParts.join(' '), 120);
        if (leadTxt && isUsableLabel(leadTxt)) {
          containerLead = [
            {
              text: leadTxt,
              strategy: 'structural-association',
              evidence: `inline text before checkboxes in <${container.tagName.toLowerCase()}>`,
              source: 'wrapping-label',
              score: 74
            }
          ];
        }
      }
      const groupCons = consolidateLabels([...seed, ...containerLead, ...exp.candidates, ...str.candidates]);
      const finalCons = groupCons.text ? groupCons : cons;
      const groupLabel =
        finalCons.text && !options.some((o) => normalizeQuestionText(o) === normalizeQuestionText(finalCons.text))
          ? finalCons.text
          : '';
      if (groupLabel && SENSITIVE_NAME_RE.test(groupLabel)) {
        sensitiveControlsExcluded += inputs.length;
        continue;
      }

      const groupInstructions =
        exp.instructions || str.instructions || extractGroupInstructions(container, inputs);
      const groupLimits = extractLimits(container, `${groupLabel} ${groupInstructions}`);
      const groupRequired: RequiredStatus = inputs.some(
        (inp) => inp.required || inp.getAttribute('aria-required') === 'true'
      )
        ? 'required'
        : detectRequired(inputs[0], container, finalCons.rawText, groupInstructions);

      pushRecord(
        container,
        [...inputs, ...auxiliaries.map(([aux]) => aux)],
        {
          id: `${documentId}:${key}`,
          order: rawRecords.length,
          originalText: groupLabel || 'Question text unavailable',
          normalizedText: normalizeQuestionText(groupLabel),
          questionType: 'checkbox-group',
          options,
          required: groupRequired,
          instructions: groupInstructions,
          sectionContext: extractSectionContext(container),
          validation: {},
          limits: groupLimits,
          hasControl: true,
          controlTag: 'input',
          controlType: 'checkbox',
          controlKey: key,
          frameId,
          frameUrl,
          documentId,
          strategies: [...new Set<ExtractionStrategy>(['grouped-extraction', ...finalCons.strategies])],
          evidence: finalCons.evidence,
          certainty: groupLabel ? finalCons.certainty : 'unresolved',
          answerState: checked.length && !awaitingAux ? 'has-value' : 'empty',
          currentValue: checked.join(', ') || undefined,
          autofillStatus: 'supported',
          subFields: auxiliaries.length
            ? auxiliaries.map(([aux]) => ({
                label:
                  cleanText(aux.getAttribute('aria-label') || aux.getAttribute('placeholder')) ||
                  'Additional response',
                questionType: aux instanceof HTMLTextAreaElement ? 'textarea' : 'text',
                controlKey: stableKey(aux),
                required: aux.hasAttribute('required') ? 'required' : 'optional',
                currentValue: (aux as HTMLInputElement | HTMLTextAreaElement).value || undefined
              }))
            : undefined,
          multiple: true
        },
        classifyField({
          key,
          tag: 'input',
          type: 'checkbox',
          label: groupLabel,
          labelSource: finalCons.source,
          name: '',
          id: '',
          autocomplete: '',
          placeholder: '',
          required: groupRequired === 'required',
          multiple: true,
          options,
          instructions: groupInstructions || undefined,
          limits: Object.keys(groupLimits).length ? groupLimits : undefined,
          currentValue: checked.join(', '),
          existingValue: checked.length > 0,
          isCustomWidget: false,
          formIndex: group.formIndex
        })
      );
    }
  } catch (e) {
    limitations.push(`Control extraction partial: ${e instanceof Error ? e.message : String(e)}`);
  }

  // --- Strategy F: Consolidation & Visual/DOM Ordering ---
  rawRecords.sort((a, b) => {
    if (a.anchor === b.anchor) return 0;
    const pos = a.anchor.compareDocumentPosition(b.anchor);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });

  // --- Strategy D (cont.): Composite date component grouping ---
  const DATE_PART_RE = /^(?:day|dd|month|mm|year|yyyy|from\s+month|from\s+year|to\s+month|to\s+year)$/i;
  const isDateOptionSelect = (q: UniversalQuestion): boolean => {
    if (q.questionType !== 'select' || q.options.length < 3) return false;
    const first = q.options.slice(0, 4).join(' ').toLowerCase();
    return (
      /\b(?:month|jan|january|day|year)\b/.test(first) || /^(?:01\s+02\s+03|1\s+2\s+3|(?:19|20)\d\d)/.test(first)
    );
  };
  const dateConsumed = new Set<string>();
  const finalRecords: typeof rawRecords = [];
  for (let i = 0; i < rawRecords.length; i++) {
    const rec = rawRecords[i];
    if (dateConsumed.has(rec.question.id)) continue;
    const partText = rec.question.originalText.trim();
    const isPartLabel =
      DATE_PART_RE.test(partText) && ['number', 'text', 'select'].includes(rec.question.questionType);
    const isDateLabelSelect = /date|birth|dob|expir/i.test(partText) && isDateOptionSelect(rec.question);
    if (!isPartLabel && !isDateLabelSelect) {
      finalRecords.push(rec);
      continue;
    }
    const parent =
      rec.anchor.closest('fieldset, .date-group, .date-fields, .cw-tabular-field, [class*="date"]') ||
      rec.anchor.parentElement;
    const siblings = parent
      ? rawRecords.filter(
          (other) =>
            !dateConsumed.has(other.question.id) &&
            parent.contains(other.anchor) &&
            ((DATE_PART_RE.test(other.question.originalText.trim()) &&
              ['number', 'text', 'select'].includes(other.question.questionType)) ||
              (isDateLabelSelect &&
                other.question.normalizedText === rec.question.normalizedText &&
                isDateOptionSelect(other.question)))
        )
      : [];
    if (siblings.length >= 2 && siblings.length <= 4 && parent && parent !== doc.body) {
      const fsLegend =
        parent.tagName === 'FIELDSET' ? cleanText(parent.querySelector('legend')?.textContent, 100) : '';
      const headingText =
        fsLegend ||
        cleanText(parent.querySelector('label, h3, h4, .date-label')?.textContent, 100) ||
        extractSectionContext(parent) ||
        'Date';
      const groupLabel = DATE_PART_RE.test(headingText) ? '' : stripTrailingMarkers(headingText);
      if (!groupLabel || !isUsableLabel(groupLabel)) {
        finalRecords.push(rec);
        continue;
      }
      for (const s of siblings) dateConsumed.add(s.question.id);
      const gKey = stableKey(parent);
      const subFields: QuestionSubField[] = siblings.map((s, idx) => ({
        label: DATE_PART_RE.test(s.question.originalText)
          ? s.question.originalText
          : `${s.question.originalText} (part ${idx + 1})`,
        questionType: s.question.questionType,
        controlKey: s.question.controlKey,
        options: s.question.options.length ? s.question.options : undefined,
        required: s.question.required
      }));
      finalRecords.push({
        anchor: parent,
        targets: siblings.flatMap((s) => s.targets),
        question: {
          id: `${documentId}:${gKey}`,
          order: i,
          originalText: groupLabel,
          normalizedText: normalizeQuestionText(groupLabel),
          questionType: 'composite-date',
          options: [],
          required: siblings.some((s) => s.question.required === 'required') ? 'required' : 'unknown',
          instructions: '',
          sectionContext: extractSectionContext(parent),
          validation: {},
          limits: {},
          hasControl: true,
          controlTag: parent.tagName.toLowerCase(),
          controlKey: gKey,
          frameId,
          frameUrl,
          documentId,
          strategies: ['grouped-extraction'],
          evidence: [
            `grouped ${siblings.length} date component controls (${siblings.map((s) => s.question.originalText).join(', ')})`
          ],
          certainty: groupLabel !== 'Date' ? 'clear' : 'uncertain',
          answerState: siblings.every((s) => s.question.answerState === 'has-value') ? 'has-value' : 'empty',
          currentValue:
            siblings
              .filter((s) => s.question.currentValue)
              .map((s) => `${s.question.originalText}: ${s.question.currentValue}`)
              .join('; ') || undefined,
          autofillStatus: 'manual-copy',
          subFields
        }
      });
      strategiesUsed.add('grouped-extraction');
    } else {
      finalRecords.push(rec);
    }
  }

  // Deduplicate exact identical element sets that slipped through separate strategies.
  const seenKeys = new Set<string>();
  const questions: UniversalQuestion[] = [];
  const detectedFields: DetectedField[] = [];
  const matchedNorms = new Set<string>();

  for (const rec of finalRecords) {
    const k = rec.question.controlKey || rec.question.id;
    if (seenKeys.has(k)) {
      duplicatesMerged++;
      continue;
    }
    seenKeys.add(k);
    rec.question.order = questions.length;
    questions.push(rec.question);
    if (rec.question.normalizedText) matchedNorms.add(rec.question.normalizedText);
    for (const text of [...rec.question.options, rec.question.instructions])
      if (text) matchedNorms.add(normalizeQuestionText(text));
    if (rec.detected && rec.detected.status !== 'ignored') {
      detectedFields.push(rec.detected);
    }
  }

  // --- Strategy E: Text-first fallback (kept separate!) ---
  let textCandidates: UniversalQuestion[] = [];
  try {
    textCandidates = extractTextFallbackCandidates(
      win,
      roots,
      matchedNorms,
      frameId,
      frameUrl,
      documentId,
      questions.length,
      isInActiveRegion
    );
    if (textCandidates.length) strategiesUsed.add('text-fallback');
  } catch (e) {
    limitations.push(`Text fallback skipped: ${e instanceof Error ? e.message : String(e)}`);
  }

  const unresolvedControls = questions.filter((q) => q.certainty === 'unresolved').length;
  if (inaccessibleComponents.length) {
    limitations.push(`${inaccessibleComponents.length} embedded frame(s) were inaccessible from this frame.`);
  }
  if (questions.some((q) => q.autofillStatus === 'file-manual')) {
    limitations.push('Custom file-picker upload buttons require manual upload in the page dialog.');
  }
  if (textCandidates.length) {
    limitations.push(
      `${textCandidates.length} visible prompt(s) had no matched control and are listed separately.`
    );
  }
  if (!questions.length && !textCandidates.length) {
    limitations.push('No form fields or application prompts were visible in the rendered DOM right now.');
  }

  let origin = '';
  try {
    origin = new URL(frameUrl).origin;
  } catch {
    origin = frameUrl;
  }

  const diagnostics: ExtractionDiagnostics = {
    frameId,
    frameOrigin: origin,
    documentTitle: cleanText(doc.title, 120),
    durationMs: Number((performance.now() - start).toFixed(2)),
    nativeControlsDiscovered,
    customControlsDiscovered,
    shadowRootsTraversed,
    sensitiveControlsExcluded,
    candidatesIdentified: questions.length + textCandidates.length + duplicatesMerged,
    strategiesUsed: [...strategiesUsed],
    duplicatesMerged,
    unresolvedControls,
    textFallbackCandidates: textCandidates.length,
    inaccessibleComponents,
    limitations,
    incrementalRescans: opts.incrementalRescans ?? 0,
    lastScanMode: opts.scanMode ?? 'full'
  };

  const actions = discoverApplicationActions(
    doc,
    win,
    roots,
    activeRegionEl,
    activeRegion.id,
    frameId,
    documentId,
    stableKey
  );
  const validationIssues = detectValidationIssues(doc, win, activeRegionEl, questions, elementLocators);
  // A new, explicit receipt can coexist with an empty reset form and native
  // validation failures. The content script captures the baseline before dispatch.
  const submissionOutcome = detectSubmissionOutcome(doc, win, !!opts.checkSubmission, {
    roots, baseline: opts.submissionBaseline, formReplaced: questions.length === 0
  });

  const optionalJob = extractJobContext(doc, questions.length > 0, frameUrl);
  return {
    sessionId,
    application: applicationContext(doc),
    url: frameUrl,
    title: doc.title || '',
    extractedAt: new Date().toISOString(),
    questions,
    textCandidates,
    sensitiveMeta,
    detectedFields,
    activeRegion,
    regions,
    actions,
    validationIssues,
    submissionOutcome,
    diagnostics,
    optionalContext: {
      prohibitsAi: prohibitsAi(doc.body?.innerText || ''),
      portalLabel: optionalJob.portalLabel,
      jobTitle: optionalJob.jobTitle,
      company: optionalJob.company,
      descriptionPreview: optionalJob.descriptionPreview,
      pageKind: optionalJob.pageKind,
      applyCtaText: optionalJob.applyCtaText
    }
  };
}
