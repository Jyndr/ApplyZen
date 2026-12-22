import { findAnswers, scopes, type ApplicationContext } from './answer-memory';
import { answerKey, approvedAnswers, remember } from './answers';
import type { DetectedField } from './fields';
import { download, getOriginal } from './files';
import type { Knowledge } from './knowledge';
import { buildFillPlan, type FillPayloadItem, type FillPlanItem, type FillResultItem } from './match';
import type { Source } from './model';
import { prepareAnswerContext, type ReuseScope } from './retrieval';
import { load } from './storage';
import type {
  ExtractionDiagnostics,
  UniversalExtractionResult,
  UniversalQuestion
} from './universal-schema';

export interface ScannerContext {
  getKnowledge: () => Knowledge;
  getLatestDocument: () => Source | undefined;
}

function pill(text: string, cls: string): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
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

function sanitizeLocation(url?: string): string {
  if (!url) return 'this tab';
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'this local file';
    if (u.protocol === 'chrome:' || u.protocol === 'chrome-extension:' || u.protocol === 'edge:') {
      return `${u.protocol}//`;
    }
    return u.hostname;
  } catch {
    return 'this page';
  }
}

function originPattern(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    return `${u.origin}/*`;
  } catch {
    return undefined;
  }
}

const AUTOFILL_LABELS: Record<UniversalQuestion['autofillStatus'], string> = {
  supported: 'Autofillable',
  'widget-adapter': 'Autofillable widget',
  'manual-copy': 'Copy / manual',
  'file-manual': 'Manual upload',
  unsupported: 'Manual only',
  'no-control': 'No control'
};

export function mountScanner(
  container: HTMLElement,
  ctx: ScannerContext,
  onStatus: (msg: string) => void
) {
  const drafts = new Map<string, string>();
  const validationErrors = new Map<string, string>();
  const outcomes = new Map<string, { value: string; ok: boolean; reason?: string }>();
  const attempted = new Set<string>();
  const activeFills = new Set<string>();
  const reuseOptions = new Map<string, { scope: ReuseScope; project?: string; expiresAt?: string }>();

  let sessionActive = false;
  let sessionStopped = false;
  let activeSessionId = '';
  let activeTabId: number | undefined;
  let activeTabUrl = '';
  let activeAppSession = '';
  let continuous = false;
  let filling = false;
  let permissionBlockedOrigin: string | undefined;
  let permissionMessage = '';

  const frameResults = new Map<number, UniversalExtractionResult>();
  const pendingUpdates = new Map<number, UniversalExtractionResult>();
  let allQuestions: UniversalQuestion[] = [];
  let allTextCandidates: UniversalQuestion[] = [];
  let allDetectedFields: DetectedField[] = [];
  let fieldFrameMap = new Map<string, number>();
  let plan: FillPlanItem[] = [];
  let answers: Awaited<ReturnType<typeof approvedAnswers>> = {};
  let savedState: Awaited<ReturnType<typeof load>> | undefined;

  function isBusy() {
    return filling || activeFills.size > 0;
  }

  function scheduleContinuous() {
    if (continuous && sessionActive && !isBusy()) {
      setTimeout(() => {
        if (continuous && sessionActive && !isBusy()) void runAutofill(true);
      }, 250);
    }
  }

  function clearSessionState(keepStoppedNotice = false) {
    sessionActive = false;
    sessionStopped = keepStoppedNotice;
    activeSessionId = '';
    activeAppSession = '';
    continuous = false;
    frameResults.clear();
    pendingUpdates.clear();
    allQuestions = [];
    allTextCandidates = [];
    allDetectedFields = [];
    fieldFrameMap.clear();
    plan = [];
    reuseOptions.clear();
    attempted.clear();
    outcomes.clear();
    drafts.clear();
    validationErrors.clear();
    company.value = '';
    role.value = '';
  }

  function updateBadge(active: boolean, count: number) {
    if (activeTabId === undefined) return;
    void chrome.runtime
      .sendMessage({
        type: 'applypilot:session-badge',
        tabId: activeTabId,
        active,
        count
      })
      .catch(() => {});
  }

  function primaryExtraction(): UniversalExtractionResult | undefined {
    const entries = [...frameResults.values()];
    if (!entries.length) return undefined;
    return entries.sort(
      (a, b) =>
        b.questions.length - a.questions.length ||
        Number(a.diagnostics.frameId === 0 ? -1 : 1) - Number(b.diagnostics.frameId === 0 ? -1 : 1)
    )[0];
  }

  function mergeFrameResults() {
    const sortedFrames = [...frameResults.entries()].sort(([a], [b]) => a - b);
    allQuestions = [];
    allTextCandidates = [];
    allDetectedFields = [];
    fieldFrameMap = new Map();
    let order = 0;

    for (const [fId, res] of sortedFrames) {
      for (const q of res.questions) {
        const mergedQ = { ...q, frameId: fId, order: order++ };
        allQuestions.push(mergedQ);
        if (q.controlKey) fieldFrameMap.set(q.controlKey, fId);
      }
      for (const tc of res.textCandidates) {
        allTextCandidates.push({ ...tc, frameId: fId });
      }
      for (const df of res.detectedFields) {
        allDetectedFields.push(df);
        fieldFrameMap.set(df.key, fId);
      }
    }
    const primary = primaryExtraction();
    activeAppSession = primary?.application?.session || '';
    updateBadge(sessionActive, allQuestions.length);
  }

  function adoptFrameResult(fId: number, res: UniversalExtractionResult) {
    const prev = frameResults.get(fId);
    const primary = primaryExtraction();
    const isPrimary = !primary || primary.diagnostics.frameId === fId;
    if (isPrimary && prev?.application?.session && prev.application.session !== res.application?.session) {
      continuous = false;
      company.value = '';
      role.value = '';
      attempted.clear();
      outcomes.clear();
      drafts.clear();
      validationErrors.clear();
      reuseOptions.clear();
    }
    frameResults.set(fId, res);
  }

  function applyPendingUpdates() {
    if (!pendingUpdates.size) return;
    for (const [fId, res] of pendingUpdates) {
      adoptFrameResult(fId, res);
    }
    pendingUpdates.clear();
    mergeFrameResults();
    rebuildPlan();
    render();
  }

  function application(): ApplicationContext {
    const primary = primaryExtraction();
    return {
      ...(primary?.application || { identity: activeTabUrl || '', session: activeAppSession }),
      company: company.value,
      role: role.value
    };
  }

  function reuse(key: string) {
    return { app: application(), ...(reuseOptions.get(key) || { scope: 'application' as const }) };
  }

  // Controls shared across views
  const permBanner = document.createElement('div');
  permBanner.className = 'review-warning';
  permBanner.hidden = true;
  const permText = document.createElement('p');
  permText.style.margin = '0 0 8px';
  const permBtn = document.createElement('button');
  permBtn.type = 'button';
  permBtn.className = 'btn-sm';
  permBtn.textContent = 'Grant access to this site';
  permBtn.onclick = async () => {
    const pattern = permissionBlockedOrigin;
    if (!pattern) return;
    try {
      const granted = await chrome.permissions.request({ origins: [pattern] });
      if (granted) {
        permissionBlockedOrigin = undefined;
        permissionMessage = '';
        permBanner.hidden = true;
        void startScan();
      } else {
        onStatus('Access was not granted. You can also click the ApplyPilot toolbar icon on that tab.');
      }
    } catch (e) {
      onStatus(e instanceof Error ? e.message : String(e));
    }
  };
  permBanner.append(permText, permBtn);

  const output = document.createElement('div');
  output.id = 'scan-results';

  const company = document.createElement('input');
  company.placeholder = 'Company (confirm for company-specific reuse)';
  company.setAttribute('aria-label', 'Application company');
  const role = document.createElement('input');
  role.placeholder = 'Role (confirm for role-specific reuse)';
  role.setAttribute('aria-label', 'Application role');
  const contextDetails = document.createElement('details');
  const contextTitle = document.createElement('summary');
  contextTitle.textContent = 'Application context for saved answers';
  contextDetails.append(contextTitle, company, role);
  company.onchange = role.onchange = () => {
    continuous = false;
    rebuildPlan();
    render();
  };

  const manual = document.createElement('details');
  const manualTitle = document.createElement('summary');
  manualTitle.textContent = 'Find supporting knowledge / manual question';
  const questionInput = document.createElement('textarea');
  questionInput.placeholder = 'Paste an application question';
  const searchBtn = document.createElement('button');
  searchBtn.type = 'button';
  searchBtn.className = 'btn-secondary btn-sm';
  searchBtn.textContent = 'Find knowledge';
  const searchResults = document.createElement('div');
  searchBtn.onclick = async () => {
    const context = prepareAnswerContext(questionInput.value, await load());
    searchResults.replaceChildren();
    for (const hit of findAnswers(questionInput.value, application(), await approvedAnswers(), await load())) {
      const row = document.createElement('p');
      row.textContent = (hit.stale ? 'Review required: ' + hit.stale + ' · ' : 'Approved answer · ') + hit.answer.value;
      if (!hit.stale) {
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'btn-ghost btn-sm';
        copy.textContent = 'Copy answer';
        copy.onclick = () => void copyText(hit.answer.value, copy);
        row.append(copy);
      }
      searchResults.append(row);
    }
    for (const hit of [...context.knowledge, ...context.needsReview]) {
      const row = document.createElement('p');
      row.textContent = (hit.approved ? '' : 'Needs review · ') + hit.source + ' · ' + hit.text;
      searchResults.append(row);
    }
    if (!searchResults.childNodes.length) {
      searchResults.textContent = 'No supporting information found. Add or clarify candidate information.';
    }
  };
  manual.append(manualTitle, questionInput, searchBtn, searchResults);
  container.replaceChildren(permBanner, contextDetails, manual, output);

  async function copyText(text: string, btn: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(text);
      const old = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => {
        btn.textContent = old;
      }, 1200);
    } catch {
      onStatus('Could not copy to clipboard.');
    }
  }

  function rebuildPlan() {
    if (!allDetectedFields.length) {
      plan = [];
      return;
    }
    const previous = new Map(plan.map(p => [p.key, p]));
    const doc = savedState?.documents.at(-1) || ctx.getLatestDocument();
    const primary = primaryExtraction();
    const primaryFrameId = primary?.diagnostics.frameId;
    const fresh = buildFillPlan(allDetectedFields, savedState?.knowledge || ctx.getKnowledge(), {
      resumeDocId: doc?.id,
      resumeName: doc?.name,
      jobTitle: primary?.optionalContext?.jobTitle
    });

    plan = fresh.map(item => {
      const field = allDetectedFields.find(f => f.key === item.key)!;
      const itemFrameId = fieldFrameMap.get(item.key);
      // Only auto-select autofill checkboxes for the primary application frame
      // when multiple accessible frames exist (e.g. embedded ATS iframe inside a wrapper page).
      if (frameResults.size > 1 && primaryFrameId !== undefined && itemFrameId !== primaryFrameId) {
        item.selected = false;
      }
      const candidates = savedState ? findAnswers(field.label, application(), answers, savedState) : [];
      const remembered = candidates.find(a => !a.stale)?.answer;
      const outdated = candidates.find(a => a.stale);
      const memory = (remembered || outdated?.answer)?.memory;
      if (memory && !reuseOptions.has(item.key)) {
        reuseOptions.set(item.key, {
          scope: memory.reuseScope,
          project: memory.reuseScope === 'project' ? memory.context : undefined,
          expiresAt: memory.expiresAt
        });
      }
      if (!remembered && outdated && !field.existingValue) {
        item.status = 'manual';
        item.selected = false;
        item.value = '';
        item.displayValue = '';
        item.note = 'Needs review: ' + outdated.stale + ' — saved answer: ' + outdated.answer.value;
      }

      if (remembered && !field.existingValue && field.status !== 'ignored') {
        item.value = remembered.value;
        item.displayValue = remembered.value;
        item.status =
          field.status === 'unsupported'
            ? 'manual'
            : field.options?.length && !field.options.includes(item.value)
              ? 'manual'
              : 'ready';
        item.selected = item.status === 'ready';
        if (field.options?.includes(item.value)) item.matchedOption = item.value;
        if (frameResults.size > 1 && primaryFrameId !== undefined && itemFrameId !== primaryFrameId) {
          item.selected = false;
        }
      }

      const outcome = outcomes.get(item.key);
      if (outcome) {
        if (outcome.ok && field.currentValue === outcome.value) {
          drafts.delete(item.key);
          return { ...item, value: outcome.value, displayValue: outcome.value, status: 'filled', selected: false };
        }
        if (!outcome.ok && !field.existingValue) {
          return { ...item, value: outcome.value, displayValue: outcome.value, status: 'failed', note: outcome.reason, selected: false };
        }
      }

      const draft = drafts.get(item.key);
      if (draft !== undefined && (draft === field.currentValue || draft === item.value)) {
        drafts.delete(item.key);
      }
      const prev = previous.get(item.key);
      if (prev && item.status === 'ready' && prev.status === 'ready') {
        return { ...item, selected: prev.selected };
      }
      return item;
    });
  }

  let fillBtn: HTMLButtonElement | undefined;
  function updateFillButton() {
    if (!fillBtn) return;
    const count = plan.filter(p => p.status === 'ready' && p.selected).length;
    fillBtn.textContent = count > 0 ? `Autofill ${count} supported field${count === 1 ? '' : 's'}` : 'Autofill selected';
    fillBtn.disabled = count === 0;
  }

  function renderQuestionCard(q: UniversalQuestion, item?: FillPlanItem, field?: DetectedField): HTMLElement {
    const row = document.createElement('div');
    row.className = `af-row ux-q-card af-${item?.status || 'manual'}`;
    if (q.controlKey) row.dataset.fieldKey = q.controlKey;

    const left = document.createElement('div');
    left.className = 'af-row-left';

    if (item && item.status === 'ready') {
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = item.selected;
      check.setAttribute('aria-label', `Fill ${item.label}`);
      check.onchange = () => {
        item.selected = check.checked;
        updateFillButton();
      };
      left.append(check);
    }

    const textWrap = document.createElement('div');
    textWrap.className = 'af-row-text';

    const labelLine = document.createElement('div');
    labelLine.className = 'af-label-line';
    const orderTag = document.createElement('span');
    orderTag.className = 'ux-q-order';
    orderTag.textContent = `Q${q.order + 1}`;
    const label = document.createElement('span');
    label.className = 'af-label';
    label.textContent = q.originalText;
    labelLine.append(orderTag, label);
    if (q.required === 'required') labelLine.append(pill('Required', 'pill-req'));
    else if (q.required === 'optional') labelLine.append(pill('Optional', 'pill-muted'));
    if (q.certainty === 'uncertain') labelLine.append(pill('Uncertain', 'pill-review'));
    else if (q.certainty === 'unresolved') labelLine.append(pill('Unresolved', 'pill-review'));
    textWrap.append(labelLine);

    const metaParts: string[] = [q.questionType, AUTOFILL_LABELS[q.autofillStatus]];
    if (q.sectionContext) metaParts.push(q.isRepeatedGroup && q.repeatIndex ? `${q.sectionContext} #${q.repeatIndex}` : q.sectionContext);
    if (q.limits.wordLimit) metaParts.push(`max ${q.limits.wordLimit} words`);
    if (q.limits.charLimit) metaParts.push(`max ${q.limits.charLimit} chars`);
    else if (q.limits.maxLength) metaParts.push(`max ${q.limits.maxLength} chars`);
    if (q.validation.pattern) metaParts.push('pattern validation');
    if (q.validation.accept) metaParts.push(`accept: ${q.validation.accept}`);
    const meta = document.createElement('span');
    meta.className = 'ux-q-meta';
    meta.textContent = metaParts.join(' · ');
    textWrap.append(meta);

    if (q.instructions) {
      const instr = document.createElement('p');
      instr.className = 'af-note';
      instr.style.margin = '2px 0';
      instr.textContent = q.instructions;
      textWrap.append(instr);
    }

    if (q.options.length > 0) {
      if (q.options.length <= 6) {
        const optWrap = document.createElement('div');
        optWrap.className = 'ux-options';
        for (const o of q.options) optWrap.append(pill(o, 'ux-opt-chip'));
        textWrap.append(optWrap);
      } else {
        const optDet = document.createElement('details');
        optDet.className = 'ux-opt-details';
        const optSum = document.createElement('summary');
        optSum.textContent = `Options (${q.options.length})`;
        const optWrap = document.createElement('div');
        optWrap.className = 'ux-options';
        for (const o of q.options.slice(0, 80)) optWrap.append(pill(o, 'ux-opt-chip'));
        optDet.append(optSum, optWrap);
        textWrap.append(optDet);
      }
    }

    if (q.subFields?.length) {
      const subDet = document.createElement('details');
      subDet.className = 'ux-opt-details';
      const subSum = document.createElement('summary');
      subSum.textContent = q.questionType === 'matrix' ? `Matrix rows (${q.subFields.length})` : `Parts (${q.subFields.length})`;
      const subList = document.createElement('ul');
      subList.className = 'ux-sublist';
      for (const sf of q.subFields) {
        const li = document.createElement('li');
        li.textContent = `${sf.label} (${sf.questionType}${sf.required === 'required' ? ', required' : ''})`;
        subList.append(li);
      }
      subDet.append(subSum, subList);
      textWrap.append(subDet);
    }

    if (q.uncertainCandidates?.length) {
      const alt = document.createElement('span');
      alt.className = 'af-note';
      alt.textContent = `Alternative label candidate(s): ${q.uncertainCandidates.join(' / ')}`;
      textWrap.append(alt);
    }

    const answerVal = item?.displayValue === 'true' ? 'Yes' : item?.displayValue === 'false' ? 'No' : item?.displayValue || q.currentValue || '';
    if (item && (item.status === 'ready' || item.status === 'filled' || item.status === 'existing') && answerVal) {
      const val = document.createElement('span');
      val.className = 'af-value';
      val.textContent = answerVal;
      textWrap.append(val);
    } else if (item?.note && item.status !== 'ready') {
      const note = document.createElement('span');
      note.className = 'af-note';
      note.textContent = item.note;
      textWrap.append(note);
    }

    const right = document.createElement('div');
    right.className = 'af-row-right';

    if (item && validationErrors.has(item.key)) {
      right.append(pill('Invalid', 'pill-danger'));
    } else if (item?.status === 'filled') {
      right.append(pill('Filled', 'pill-ok'));
    } else if (item?.status === 'existing') {
      right.append(pill('On page', 'pill-muted'));
      if (field && field.type !== 'file' && field.status !== 'ignored' && field.status !== 'unsupported') {
        const val = field.currentValue || item.displayValue;
        if (val.trim()) {
          const saveExisting = document.createElement('button');
          saveExisting.type = 'button';
          saveExisting.className = 'btn-ghost btn-sm';
          saveExisting.textContent = 'Save';
          saveExisting.setAttribute('aria-label', `Save for future applications ${item.label}`);
          saveExisting.onclick = async () => {
            try {
              const url = activeTabUrl || q.frameUrl;
              let saved = await remember(field, val, url, false, reuse(item.key));
              if (!saved) {
                if (!confirm('This differs from your saved information. Replace the saved value? Cancel keeps the saved value.')) return;
                saved = await remember(field, val, url, true, reuse(item.key));
              }
              answers = await approvedAnswers();
              savedState = await load();
              onStatus('Saved for future applications. Website value was preserved.');
              render();
            } catch (e) {
              onStatus(String(e));
            }
          };
          right.append(saveExisting);
        }
      }
    } else if (item?.status === 'failed') {
      right.append(pill(item.note || 'Manual', 'pill-review'));
    }

    if (item?.isFile && item.fileDocId && (item.status === 'ready' || item.status === 'failed' || item.status === 'manual')) {
      const dl = document.createElement('button');
      dl.type = 'button';
      dl.className = 'btn-ghost btn-sm';
      dl.textContent = 'Download';
      dl.onclick = async () => {
        const file = await getOriginal(item.fileDocId!);
        if (file) download(file, item.fileName || file.name);
        else onStatus('Original resume file is not saved yet.');
      };
      right.append(dl);
    } else if (item?.value && item.status !== 'filled') {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'btn-ghost btn-sm';
      copy.textContent = 'Copy';
      copy.setAttribute('aria-label', `Copy ${item.label}`);
      copy.onclick = () => void copyText(item.value, copy);
      right.append(copy);
    }

    const canEditInline =
      !!field &&
      !!item &&
      q.hasControl &&
      field.status !== 'ignored' &&
      field.type !== 'file' &&
      q.questionType !== 'matrix' &&
      q.questionType !== 'composite-date' &&
      item.status !== 'filled' &&
      item.status !== 'existing' &&
      (item.status === 'missing' ||
        item.status === 'manual' ||
        item.status === 'failed' ||
        field.canonical === 'openQuestion' ||
        !!answers[answerKey(field.label, activeTabUrl || q.frameUrl)]);

    if (canEditInline && field && item) {
      const options = field.type === 'checkbox' && !field.options?.length ? ['true', 'false'] : field.options;
      const input = document.createElement(
        options?.length
          ? 'select'
          : field.type === 'textarea' || field.canonical === 'openQuestion' || q.questionType === 'textarea'
            ? 'textarea'
            : 'input'
      ) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

      if (input instanceof HTMLSelectElement) {
        for (const v of ['', ...(options || [])]) {
          const opt = document.createElement('option');
          opt.value = v;
          opt.textContent = v === '' ? 'Choose…' : v === 'true' ? 'Yes' : v === 'false' ? 'No' : v;
          input.append(opt);
        }
      } else if (input instanceof HTMLInputElement) {
        input.type =
          field.type === 'tel'
            ? 'tel'
            : field.type === 'email'
              ? 'email'
              : field.type === 'date'
                ? 'date'
                : field.type === 'url' || ['portfolio', 'github', 'linkedin'].includes(field.canonical || '')
                  ? 'url'
                  : 'text';
        input.placeholder = `Enter ${item.label.toLowerCase()}…`;
      } else {
        input.placeholder = 'Write your response…';
      }

      const baseValue = field.currentValue || item.value;
      const baseLabel = item.value ? 'Saved or extracted suggestion' : '';
      input.setAttribute('aria-label', 'Answer ' + item.label);
      input.value = drafts.get(item.key) ?? baseValue;
      const errText = validationErrors.get(item.key);
      const stateLabel = document.createElement('small');
      stateLabel.className = errText ? 'af-error-text' : 'af-state-label';
      stateLabel.textContent = errText || (drafts.has(item.key) ? 'Unsaved edit' : baseLabel);
      stateLabel.hidden = !stateLabel.textContent;
      input.oninput = () => {
        validationErrors.delete(item.key);
        if (input.value === baseValue) drafts.delete(item.key);
        else drafts.set(item.key, input.value);
        stateLabel.className = 'af-state-label';
        stateLabel.textContent = drafts.has(item.key) ? 'Unsaved edit' : baseLabel;
        stateLabel.hidden = !stateLabel.textContent;
      };

      const scope = document.createElement('select');
      scope.setAttribute('aria-label', 'Reuse scope ' + item.label);
      for (const value of scopes) {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = value;
        scope.append(opt);
      }
      scope.value = reuseOptions.get(item.key)?.scope || 'application';
      const project = document.createElement('input');
      project.placeholder = 'Project name for project scope';
      project.setAttribute('aria-label', 'Project context ' + item.label);
      project.value = reuseOptions.get(item.key)?.project || '';
      const expiry = document.createElement('input');
      expiry.type = 'date';
      expiry.setAttribute('aria-label', 'Review date ' + item.label);
      expiry.value = reuseOptions.get(item.key)?.expiresAt?.slice(0, 10) || '';
      const updateReuse = () =>
        reuseOptions.set(item.key, {
          scope: scope.value as ReuseScope,
          project: project.value,
          expiresAt: expiry.value || undefined
        });
      scope.onchange = project.oninput = expiry.onchange = updateReuse;

      const executeSingleFill = async (persist: boolean) => {
        if (!sessionActive || filling || activeFills.has(item.key)) return;
        try {
          const val = input.value;
          if (!input.checkValidity() || !val.trim()) {
            const msg = `Invalid ${item.label}: ${
              options?.length
                ? 'Please select ' + options.map(v => (v === 'true' ? 'Yes' : v === 'false' ? 'No' : v)).join(' or ') + '.'
                : input.validationMessage || 'Please enter an answer.'
            }`;
            validationErrors.set(item.key, msg);
            onStatus(msg);
            render();
            return;
          }
          validationErrors.delete(item.key);
          activeFills.add(item.key);
          if (persist) {
            const url = activeTabUrl || q.frameUrl;
            let saved = await remember(field, val, url, false, reuse(item.key));
            if (!saved) {
              if (!confirm('This differs from your saved information. Replace the saved value? Cancel keeps the saved value.')) return;
              saved = await remember(field, val, url, true, reuse(item.key));
            }
            answers = await approvedAnswers();
            savedState = await load();
          }
          if (field.status === 'unsupported' || q.autofillStatus === 'manual-copy' || q.autofillStatus === 'unsupported') {
            await copyText(val, saveBtn);
            item.value = val;
            item.displayValue = val;
            item.status = 'manual';
            item.note = 'Saved answer available to copy';
            drafts.delete(item.key);
            render();
            return;
          }
          drafts.delete(item.key);
          const targetFrameId = fieldFrameMap.get(item.key) ?? q.frameId ?? 0;
          const response = await chrome.tabs.sendMessage(
            activeTabId!,
            {
              type: 'applypilot:fill',
              sessionId: activeSessionId,
              applicationSession: frameResults.get(targetFrameId)?.application?.session,
              items: [
                {
                  key: item.key,
                  type: field.type,
                  value: val,
                  matchedOption: options?.includes(val) ? val : undefined,
                  widgetAdapter: field.widgetAdapter
                }
              ]
            },
            { frameId: targetFrameId }
          );
          const result = response?.results?.[0];
          outcomes.set(item.key, { value: val, ok: !!result?.ok, reason: result?.reason });
          item.value = val;
          item.displayValue = val === 'true' ? 'Yes' : val === 'false' ? 'No' : val;
          item.status = result?.ok ? 'filled' : 'failed';
          item.note = result?.ok
            ? persist
              ? 'Saved and filled'
              : 'Filled for this application'
            : result?.reason || 'Copy and paste manually';
          if (result?.ok) drafts.delete(item.key);
          if (response?.result) {
            adoptFrameResult(targetFrameId, response.result as UniversalExtractionResult);
            mergeFrameResults();
            rebuildPlan();
          }
          onStatus(item.note!);
          render();
        } catch (e) {
          onStatus(String(e));
        } finally {
          activeFills.delete(item.key);
          applyPendingUpdates();
          scheduleContinuous();
        }
      };

      const btnRow = document.createElement('div');
      btnRow.className = 'af-editor-actions';
      const fillOnly = document.createElement('button');
      fillOnly.type = 'button';
      fillOnly.className = 'btn-secondary btn-sm';
      fillOnly.textContent = 'Fill now';
      fillOnly.setAttribute('aria-label', 'Fill now ' + item.label);
      fillOnly.onclick = () => void executeSingleFill(false);

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn-sm';
      const manualOnly = field.status === 'unsupported' || q.autofillStatus === 'manual-copy' || q.autofillStatus === 'unsupported';
      saveBtn.textContent = manualOnly ? 'Save & Copy' : 'Save & Autofill';
      saveBtn.setAttribute('aria-label', 'Save & Autofill ' + item.label);
      saveBtn.onclick = () => void executeSingleFill(true);

      btnRow.append(fillOnly, saveBtn);
      const editorWrap = document.createElement('div');
      editorWrap.className = 'af-editor';
      editorWrap.append(stateLabel, input, scope, project, expiry, btnRow);
      textWrap.append(editorWrap);
    }

    left.append(textWrap);
    row.append(left, right);
    return row;
  }

  function renderDiagnostics(): HTMLElement {
    const details = document.createElement('details');
    details.id = 'diagnostics-panel';
    details.className = 'ux-diagnostics';
    const summary = document.createElement('summary');
    summary.textContent = 'Developer diagnostics';
    details.append(summary);

    const body = document.createElement('div');
    body.className = 'ux-diag-body';
    const list: ExtractionDiagnostics[] = [...frameResults.values()].map(r => r.diagnostics);
    if (!list.length) {
      body.textContent = 'No active scan diagnostics.';
      details.append(body);
      return details;
    }

    const totalNative = list.reduce((s, d) => s + d.nativeControlsDiscovered, 0);
    const totalCustom = list.reduce((s, d) => s + d.customControlsDiscovered, 0);
    const totalShadows = list.reduce((s, d) => s + d.shadowRootsTraversed, 0);
    const totalSensitive = list.reduce((s, d) => s + d.sensitiveControlsExcluded, 0);
    const totalCandidates = list.reduce((s, d) => s + d.candidatesIdentified, 0);
    const totalMerged = list.reduce((s, d) => s + d.duplicatesMerged, 0);
    const totalUnresolved = list.reduce((s, d) => s + d.unresolvedControls, 0);
    const totalTextFallback = list.reduce((s, d) => s + d.textFallbackCandidates, 0);
    const totalDuration = list.reduce((s, d) => s + d.durationMs, 0).toFixed(2);
    const strategies = [...new Set(list.flatMap(d => d.strategiesUsed))];
    const inaccessible = [...new Set(list.flatMap(d => d.inaccessibleComponents))];
    const limitations = [...new Set(list.flatMap(d => d.limitations))];
    const maxIncremental = Math.max(...list.map(d => d.incrementalRescans));
    const lastMode = list[0]?.lastScanMode || 'full';

    const rows: Array<[string, string]> = [
      ['Documents / frames scanned', String(list.length)],
      ['Native / custom controls', `${totalNative} native · ${totalCustom} custom`],
      ['Open Shadow DOM roots', String(totalShadows)],
      ['Sensitive controls excluded', String(totalSensitive)],
      ['Question candidates', String(totalCandidates)],
      ['Strategies used', strategies.join(', ') || 'none'],
      ['Duplicate candidates merged', String(totalMerged)],
      ['Unresolved associations', String(totalUnresolved)],
      ['Text-first candidates', String(totalTextFallback)],
      ['Inaccessible components', inaccessible.length ? inaccessible.join('; ') : 'none detected'],
      ['Extraction duration', `${totalDuration} ms (${lastMode}, ${maxIncremental} incremental)`]
    ];

    const dl = document.createElement('dl');
    dl.className = 'ux-diag-grid';
    for (const [k, v] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = v;
      dl.append(dt, dd);
    }
    body.append(dl);

    if (limitations.length) {
      const limTitle = document.createElement('p');
      limTitle.className = 'ux-diag-sub';
      limTitle.textContent = 'Limitations & notes';
      const ul = document.createElement('ul');
      ul.className = 'ux-sublist';
      for (const l of limitations) {
        const li = document.createElement('li');
        li.textContent = l;
        ul.append(li);
      }
      body.append(limTitle, ul);
    }

    details.append(body);
    return details;
  }

  async function locateSubmit() {
    if (!activeTabId || !sessionActive) return;
    const primaryFrame = primaryExtraction()?.diagnostics.frameId ?? 0;
    try {
      const res = (await chrome.tabs.sendMessage(
        activeTabId,
        { type: 'applypilot:focus-submit' },
        { frameId: primaryFrame }
      )) as { ok?: boolean; label?: string } | undefined;
      if (res?.ok) {
        onStatus(`Highlighted "${res.label}" on the page — review everything and click to submit.`);
      } else {
        onStatus('No Submit button is visible yet — click Next on the page if there are more steps.');
      }
    } catch {
      onStatus('Could not highlight Submit on this page.');
    }
  }

  function render() {
    output.replaceChildren();
    fillBtn = undefined;

    if (permissionMessage) {
      permText.textContent = permissionMessage;
      permBanner.hidden = false;
      permBtn.hidden = !permissionBlockedOrigin;
    } else {
      permBanner.hidden = true;
    }

    if (!sessionActive) {
      const empty = document.createElement('div');
      empty.className = 'af-empty';
      const statusBadge = pill(sessionStopped ? 'Stopped' : 'Inactive', 'pill-muted');
      const heading = document.createElement('p');
      heading.className = 'ux-idle-title';
      heading.textContent = sessionStopped
        ? 'Scan stopped — ApplyPilot is inactive on this page.'
        : 'ApplyPilot stays inactive until you activate scanning.';
      const hint = document.createElement('p');
      hint.className = 'af-note';
      hint.textContent = 'Works on any website — click Start Scan to read questions from the current page without modifying or submitting it.';
      const startBtn = document.createElement('button');
      startBtn.type = 'button';
      startBtn.id = 'start-scan-btn';
      startBtn.className = 'af-primary-btn';
      startBtn.textContent = 'Start Scan';
      startBtn.onclick = () => void startScan();
      empty.append(statusBadge, heading, hint, startBtn);
      output.append(empty);
      return;
    }

    const primary = primaryExtraction();
    const readyItems = plan.filter(p => p.status === 'ready');
    const filledItems = plan.filter(p => p.status === 'filled');
    const failedItems = plan.filter(p => p.status === 'failed');
    const unresolvedCount = allQuestions.filter(q => q.certainty === 'unresolved').length;
    const requiredLeft = allQuestions.filter(q => {
      if (q.required !== 'required') return false;
      const item = q.controlKey ? plan.find(p => p.key === q.controlKey) : undefined;
      return !item || (item.status !== 'filled' && item.status !== 'existing');
    }).length;

    const hero = document.createElement('div');
    hero.className = 'af-hero';
    const head = document.createElement('div');
    head.className = 'af-head';
    const titleWrap = document.createElement('div');
    titleWrap.style.minWidth = '0';

    const topMeta = document.createElement('div');
    topMeta.className = 'ux-top-meta';
    topMeta.append(pill('Active scan', 'pill-ok'));
    const siteTag = document.createElement('span');
    siteTag.className = 'af-site-tag';
    siteTag.textContent = sanitizeLocation(activeTabUrl || primary?.url);
    topMeta.append(siteTag);

    const title = document.createElement('h2');
    title.className = 'af-title';
    title.textContent = primary?.title || 'Current webpage';

    const subtitle = document.createElement('p');
    subtitle.className = 'af-subtitle';
    const parts: string[] = [
      `${allQuestions.length} question${allQuestions.length === 1 ? '' : 's'} extracted`
    ];
    if (allTextCandidates.length) parts.push(`${allTextCandidates.length} text prompt${allTextCandidates.length === 1 ? '' : 's'}`);
    if (unresolvedCount) parts.push(`${unresolvedCount} unresolved`);
    subtitle.textContent = parts.join(' · ');
    titleWrap.append(topMeta, title, subtitle);

    const actionWrap = document.createElement('div');
    actionWrap.className = 'ux-session-actions';
    const rescanBtn = document.createElement('button');
    rescanBtn.type = 'button';
    rescanBtn.id = 'rescan-btn';
    rescanBtn.className = 'btn-secondary btn-sm';
    rescanBtn.textContent = 'Rescan';
    rescanBtn.onclick = () => void rescanActiveTab();

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.id = 'stop-scan-btn';
    stopBtn.className = 'btn-ghost btn-sm danger-text';
    stopBtn.textContent = 'Stop Scan';
    stopBtn.onclick = () => void stopScan();
    actionWrap.append(rescanBtn, stopBtn);

    head.append(titleWrap, actionWrap);
    hero.append(head);

    if (primary?.optionalContext?.pageKind === 'listing' && allQuestions.length === 0) {
      const note = document.createElement('p');
      note.className = 'af-note';
      note.style.margin = '8px 0 0';
      note.textContent = primary.optionalContext.applyCtaText
        ? `Job posting text detected — open "${primary.optionalContext.applyCtaText}" on the page to reveal questions (scanning updates automatically while active).`
        : 'Job posting text detected — open the application form on the page to reveal questions.';
      hero.append(note);
    }

    const consent = document.createElement('label');
    consent.className = 'af-switch-row';
    const switchText = document.createElement('span');
    switchText.textContent = 'Autofill new fields during this application';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'af-switch';
    toggle.checked = continuous;
    toggle.onchange = () => {
      continuous = toggle.checked;
      if (continuous) scheduleContinuous();
    };
    consent.append(switchText, toggle);
    hero.append(consent);
    output.append(hero);

    if (readyItems.length > 0) {
      const ctaBar = document.createElement('div');
      ctaBar.className = 'af-cta-bar';
      fillBtn = document.createElement('button');
      fillBtn.type = 'button';
      fillBtn.id = 'autofill-btn';
      fillBtn.className = 'af-primary-btn';
      fillBtn.onclick = () => void runAutofill();
      updateFillButton();
      ctaBar.append(fillBtn);
      output.append(ctaBar);
    }

    const readyToSubmit =
      allQuestions.length > 0 &&
      readyItems.length === 0 &&
      failedItems.length === 0 &&
      requiredLeft === 0 &&
      filledItems.length > 0;
    if (readyToSubmit) {
      const submitCard = document.createElement('div');
      submitCard.className = 'af-submit-card';
      const info = document.createElement('div');
      const h = document.createElement('strong');
      h.textContent = 'Required fields completed';
      const sub = document.createElement('p');
      sub.textContent = 'Review every question and answer on the page before submitting manually.';
      info.append(h, sub);
      const locateBtn = document.createElement('button');
      locateBtn.type = 'button';
      locateBtn.id = 'locate-submit-btn';
      locateBtn.className = 'af-submit-btn';
      locateBtn.textContent = 'Review & locate Submit ↗';
      locateBtn.onclick = () => void locateSubmit();
      submitCard.append(info, locateBtn);
      output.append(submitCard);
    }

    // Main ordered list: EVERY extracted question stays visible regardless of autofill support.
    if (allQuestions.length > 0) {
      const group = document.createElement('div');
      group.className = 'af-group';
      const gTitle = document.createElement('div');
      gTitle.className = 'af-group-title';
      gTitle.textContent = `Extracted questions (${allQuestions.length})`;
      group.append(gTitle);
      const list = document.createElement('div');
      list.className = 'af-list';
      for (const q of allQuestions) {
        const item = q.controlKey ? plan.find(p => p.key === q.controlKey) : undefined;
        const field = q.controlKey ? allDetectedFields.find(f => f.key === q.controlKey) : undefined;
        list.append(renderQuestionCard(q, item, field));
      }
      group.append(list);
      output.append(group);
    } else {
      const noQ = document.createElement('div');
      noQ.className = 'af-group';
      const p = document.createElement('p');
      p.className = 'af-note';
      p.style.margin = '0';
      p.textContent = 'No form controls detected in the accessible DOM yet. If questions appear dynamically or inside another step, ApplyPilot will detect them while scanning remains active.';
      noQ.append(p);
      output.append(noQ);
    }

    if (allTextCandidates.length > 0) {
      const tcDet = document.createElement('details');
      tcDet.className = 'af-existing-details';
      const tcSum = document.createElement('summary');
      tcSum.textContent = `Possible text prompts without controls (${allTextCandidates.length})`;
      const tcList = document.createElement('div');
      tcList.className = 'af-list';
      for (const tc of allTextCandidates) {
        tcList.append(renderQuestionCard(tc));
      }
      tcDet.append(tcSum, tcList);
      output.append(tcDet);
    }

    output.append(renderDiagnostics());
  }

  async function resolveTargetTab(): Promise<chrome.tabs.Tab | undefined> {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.id && (!active.url || /^https?:\/\//i.test(active.url))) {
      return active;
    }
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const webTabs = tabs
      .filter(t => t.id !== undefined && (!t.url || /^https?:\/\//i.test(t.url)))
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    return webTabs[0] || active;
  }

  async function startScan() {
    permissionBlockedOrigin = undefined;
    permissionMessage = '';
    try {
      const tab = await resolveTargetTab();
      if (!tab?.id) {
        onStatus('Switch to a webpage tab and click Start Scan.');
        return;
      }
      if (tab.url?.startsWith('file:')) {
        permissionMessage = 'Enable "Allow access to file URLs" in chrome://extensions → ApplyPilot → Details, then click Start Scan.';
        onStatus(permissionMessage);
        render();
        return;
      }
      if (tab.url && !/^https?:\/\//i.test(tab.url)) {
        permissionMessage = `Browser pages (${sanitizeLocation(tab.url)}) cannot be scanned.`;
        onStatus(permissionMessage);
        render();
        return;
      }

      if (activeTabId !== undefined && activeTabId !== tab.id && sessionActive) {
        await stopScan(true);
      }

      activeTabId = tab.id;
      activeTabUrl = tab.url || '';
      activeSessionId = crypto.randomUUID();
      savedState = await load();
      answers = await approvedAnswers();

      let frameIds: number[] = [0];
      const deniedFrames: string[] = [];
      try {
        const frames = await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ['content.js']
        });
        frameIds = frames.map(f => f.frameId);
      } catch (e) {
        // Retry main frame only if a cross-origin iframe caused allFrames injection to fail.
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id, frameIds: [0] },
            files: ['content.js']
          });
          frameIds = [0];
          deniedFrames.push('one or more embedded frames denied script access');
        } catch (mainErr) {
          const msg = mainErr instanceof Error ? mainErr.message : String(mainErr || e);
          permissionBlockedOrigin = originPattern(tab.url);
          permissionMessage =
            'Access to this tab has not been granted yet. Click the ApplyPilot toolbar icon on this tab, or grant site access below, then click Start Scan.';
          onStatus(msg);
          clearSessionState(false);
          render();
          return;
        }
      }

      frameResults.clear();
      pendingUpdates.clear();
      sessionActive = true;
      sessionStopped = false;

      await Promise.all(
        frameIds.map(async fId => {
          try {
            const resp = (await chrome.tabs.sendMessage(
              tab.id!,
              { type: 'applypilot:start-scan', sessionId: activeSessionId, frameId: fId },
              { frameId: fId }
            )) as { ok?: boolean; result?: UniversalExtractionResult } | undefined;
            if (resp?.ok && resp.result) {
              if (deniedFrames.length && fId === 0) {
                resp.result.diagnostics.inaccessibleComponents.push(...deniedFrames);
              }
              frameResults.set(fId, resp.result);
            }
          } catch {
            if (fId !== 0) deniedFrames.push(`frame ${fId} inaccessible`);
          }
        })
      );

      if (!frameResults.size) {
        clearSessionState(false);
        onStatus('Could not read this page. Refresh it and click Start Scan again.');
        render();
        return;
      }

      mergeFrameResults();
      rebuildPlan();
      onStatus(`Extracted ${allQuestions.length} question${allQuestions.length === 1 ? '' : 's'} from ${frameResults.size} accessible frame${frameResults.size === 1 ? '' : 's'}.`);
      render();
    } catch (e) {
      onStatus(e instanceof Error ? e.message : String(e));
    }
  }

  async function rescanActiveTab() {
    if (!sessionActive || activeTabId === undefined) {
      void startScan();
      return;
    }
    savedState = await load();
    answers = await approvedAnswers();
    const frameIds = [...frameResults.keys()];
    await Promise.all(
      (frameIds.length ? frameIds : [0]).map(async fId => {
        try {
          const resp = (await chrome.tabs.sendMessage(
            activeTabId!,
            { type: 'applypilot:rescan', sessionId: activeSessionId },
            { frameId: fId }
          )) as { ok?: boolean; result?: UniversalExtractionResult } | undefined;
          if (resp?.ok && resp.result) frameResults.set(fId, resp.result);
        } catch {
          frameResults.delete(fId);
        }
      })
    );
    mergeFrameResults();
    rebuildPlan();
    onStatus(`Rescanned: ${allQuestions.length} question${allQuestions.length === 1 ? '' : 's'}.`);
    render();
  }

  async function stopScan(silent = false) {
    const tabId = activeTabId;
    const fIds = [...frameResults.keys()];
    clearSessionState(true);
    if (tabId !== undefined) {
      await Promise.all(
        (fIds.length ? fIds : [0]).map(fId =>
          chrome.tabs.sendMessage(tabId, { type: 'applypilot:stop-scan' }, { frameId: fId }).catch(() => {})
        )
      );
      void chrome.runtime
        .sendMessage({ type: 'applypilot:session-badge', tabId, active: false, count: 0 })
        .catch(() => {});
    }
    if (!silent) onStatus('Scan stopped. ApplyPilot is inactive on this page.');
    render();
  }

  async function runAutofill(automatic = false) {
    if (!sessionActive || activeTabId === undefined || filling || (automatic && !continuous)) return;
    savedState = await load();
    answers = await approvedAnswers();
    rebuildPlan();
    const selected = plan.filter(
      p => p.status === 'ready' && p.selected && !drafts.has(p.key) && (!automatic || !attempted.has(p.key + ':' + p.value))
    );
    if (!selected.length) return;
    filling = true;
    for (const p of selected) attempted.add(p.key + ':' + p.value);
    if (fillBtn) {
      fillBtn.disabled = true;
      fillBtn.textContent = 'Filling…';
    }
    try {
      const byFrame = new Map<number, FillPayloadItem[]>();
      for (const item of selected) {
        const fId = fieldFrameMap.get(item.key) ?? 0;
        const list = byFrame.get(fId) || [];
        if (item.isFile && item.fileDocId) {
          let original: File | undefined;
          try {
            original = await getOriginal(item.fileDocId);
          } catch {
            original = undefined;
          }
          if (!original) {
            item.status = 'failed';
            item.note = 'Upload manually';
            item.selected = false;
            continue;
          }
          list.push({
            key: item.key,
            type: item.type,
            value: item.value,
            file: {
              name: item.fileName || original.name,
              mimeType: original.type || 'application/octet-stream',
              base64: await fileToBase64(original)
            }
          });
        } else {
          list.push({
            key: item.key,
            type: item.type,
            value: item.value,
            matchedOption: item.matchedOption,
            widgetAdapter: item.widgetAdapter
          });
        }
        byFrame.set(fId, list);
      }

      if (automatic && !continuous) return;
      let count = 0;
      for (const [fId, payload] of byFrame) {
        if (!payload.length) continue;
        const res = (await chrome.tabs.sendMessage(
          activeTabId,
          {
            type: 'applypilot:fill',
            sessionId: activeSessionId,
            applicationSession: frameResults.get(fId)?.application?.session,
            items: payload
          },
          { frameId: fId }
        )) as { ok?: boolean; results?: FillResultItem[]; result?: UniversalExtractionResult } | undefined;
        if (!res?.ok || !Array.isArray(res.results)) continue;
        for (const r of res.results) {
          const sent = selected.find(p => p.key === r.key);
          if (sent) {
            outcomes.set(r.key, { value: sent.value, ok: r.ok, reason: r.reason });
            if (r.ok) {
              drafts.delete(r.key);
              count++;
            }
          }
        }
        if (res.result) adoptFrameResult(fId, res.result);
      }
      mergeFrameResults();
      rebuildPlan();
      onStatus(
        count > 0
          ? `Filled ${count} field${count === 1 ? '' : 's'}. Review everything before submitting.`
          : 'No fields could be filled automatically. Extracted answers remain available to copy.'
      );
      render();
    } catch (e) {
      onStatus(e instanceof Error ? e.message : String(e));
      render();
    } finally {
      filling = false;
      applyPendingUpdates();
      scheduleContinuous();
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg?.type === 'applypilot:extraction-update' && msg.result) {
      if (!sessionActive || msg.sessionId !== activeSessionId || sender.tab?.id !== activeTabId) return;
      const fId = sender.frameId ?? msg.frameId ?? 0;
      if (isBusy()) {
        pendingUpdates.set(fId, msg.result as UniversalExtractionResult);
        return;
      }
      adoptFrameResult(fId, msg.result as UniversalExtractionResult);
      mergeFrameResults();
      rebuildPlan();
      render();
      scheduleContinuous();
    }
    if (msg?.type === 'applypilot:session-navigated' && msg.sessionId === activeSessionId && sender.tab?.id === activeTabId) {
      // SPA navigation revokes continuous autofill consent and resets application context.
      continuous = false;
      company.value = '';
      role.value = '';
      activeTabUrl = msg.toUrl || activeTabUrl;
    }
  });

  chrome.tabs.onUpdated.addListener((id, change) => {
    if (id === activeTabId && change.status === 'loading' && sessionActive) {
      void stopScan(true);
      onStatus('Navigation detected — click Start Scan to scan the new page.');
    }
  });
  chrome.tabs.onRemoved.addListener(id => {
    if (id === activeTabId && sessionActive) {
      clearSessionState(false);
      activeTabId = undefined;
      render();
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.candidate || changes.approvedAnswers) && sessionActive) {
      void Promise.all([load(), approvedAnswers()]).then(([s, a]) => {
        savedState = s;
        answers = a;
        if (isBusy()) return;
        rebuildPlan();
        render();
      });
    }
  });

  render();
  return {
    scan: startScan,
    stop: stopScan,
    refresh: () => {
      rebuildPlan();
      render();
    }
  };
}
