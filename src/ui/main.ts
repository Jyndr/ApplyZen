import { recordUsage } from '../storage/provider-usage';
import { aiRemove, aiStatus, type AiStatus } from '../ai/client';
import {
  deleteResumeIntelligenceIfUnused,
  mergeResumeSuggestions,
  getResumeIntelligence,
  requestResumeInterpretation,
  saveResumeIntelligence
} from '../ai/resume-interpretation';
import { providerDisplayName } from '../ai/types';
import { extract, readDocumentBytes } from '../extraction/resume/document-reader';
import { combineExtractions } from '../features/resume/combine-extractions';
import { recognize } from '../extraction/resume/resume-parser';
import { blankKnowledge, knowledgeSchema, mergeKnowledge } from '../features/profile/candidate-knowledge';
import { emptyState, projectPrompt, reportSchema, type Source } from '../features/profile/candidate-model';
import { clear, load, save, storageBytes } from '../storage/candidate-repository';
import {
  clearOriginals,
  deleteOriginal,
  download,
  getOriginal,
  saveOriginal
} from '../storage/original-files';
import { mountAccessSettings } from './access-settings';
import { mountScanner } from './application/application-controller';
import { $ } from './elements';
import { renderHistory } from './history';
import { editor } from './profile/profile-editor';
import { canLearnClaim, pendingClaims, reconcileReview } from '../features/profile/claim-review';
import { extractionProgress } from './profile/extraction-progress';
import { reviewProfile } from './profile/profile-review';
import { initSettings } from './settings';
import './styles/application.css';
import './styles/base.css';
import './styles/forms.css';
import './styles/profile.css';
import './styles/settings.css';
import './styles/workspace.css';
import { ICON_COLLAPSE, ICON_MINIMIZE, workspaceMarkup } from './workspace-markup';

if (import.meta.env.MODE === 'diagnostics') void import('./styles/diagnostics.css');

const urlParams = new URLSearchParams(location.search);
const isExpandedView = urlParams.get('view') === 'full';
const paramTabIdRaw = urlParams.get('tabId');
const paramTabId = paramTabIdRaw && /^\d+$/.test(paramTabIdRaw) ? Number(paramTabIdRaw) : undefined;
const initialViewParam = urlParams.get('panel');
const explicitActivate = urlParams.get('activate') === '1';

const app = $('app');
app.innerHTML = workspaceMarkup;
if (isExpandedView) app.classList.add('is-expanded');

let state = await load();
if (!state.onboardingStarted && (state.documents.some((d) => !d.pendingReview) || state.knowledge?.name || state.knowledge?.email))
  state.onboardingStarted = true;
let pending: Source | undefined;
let connection: AiStatus | undefined;
let setupProvider = !state.onboardingStarted;
let firstRun = !state.onboardingStarted;

function updateProgress(index: number) {
  $('setup-progress').hidden = !firstRun;
  $('setup-progress').querySelectorAll('li').forEach((item, i) => {
    if (i === index) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  });
}
let processing = false;
let saving = false;
let dirty = false;
let readProfile: ReturnType<typeof editor>;
let currentStep = 'detect';
const value = (id: string) => $<HTMLInputElement>(id).value;
const status = (s: string) => {
  $('status').textContent = s;
};
function action(id: string, fn: () => Promise<void> | void) {
  $(id).addEventListener('click', () => {
    Promise.resolve()
      .then(() => {
        if (processing) throw Error('Wait for extraction to finish.');
        if (saving) throw Error('Wait for saving to finish.');
        return fn();
      })
      .catch((e) => status(e.message || String(e)));
  });
}

function show(step: string) {
  if (!state.onboardingStarted && !connection?.unlocked && step !== 'profile' &&
      !(step === 'upload' && state.documents.length)) step = 'settings';
  if (!state.onboardingStarted && step === 'profile' && !connection?.unlocked && !pending) step = 'settings';
  setupProvider = step === 'settings' && !state.onboardingStarted;
  $('settings-section').classList.toggle('setup-provider', setupProvider);
  $('settings-title').textContent = setupProvider ? 'Connect your AI provider' : 'AI Intelligence & Settings';
  $('setup-continue').hidden = !setupProvider;
  $('open-profile-btn').hidden = !state.onboardingStarted;
  $('nav-settings').hidden = setupProvider;
  if (state.onboardingStarted && step !== 'ready') firstRun = false;
  updateProgress(step === 'ready' ? 4 : step === 'profile' ? 3 : step === 'upload' ? 1 : 0);
  if (step !== currentStep) {
    $('status').textContent = '';
    window.scrollTo(0, 0);
  }
  currentStep = step;
  app.dataset.screen = step;
  $('workspace-nav').hidden = (step === 'detect' && !isExpandedView) || !state.onboardingStarted;
  if (step !== 'settings') {
    $<HTMLInputElement>('ai-api-key').value = '';
    $<HTMLInputElement>('ai-unlock-secret').value = '';
  }
  $('nav-settings').setAttribute('aria-pressed', String(step === 'settings'));

  for (const id of ['upload', 'profile', 'preferences', 'knowledge', 'detect', 'settings', 'history', 'ready']) {
    $(id + '-section').hidden = id !== step;
  }
  const profileBtn = $('open-profile-btn');
  if (['profile', 'preferences', 'knowledge'].includes(step)) profileBtn.setAttribute('aria-pressed', 'true');
  else profileBtn.setAttribute('aria-pressed', 'false');
  const subMap: Record<string, string> = {
    profile: 'profile-details-step',
    preferences: 'preferences-step',
    upload: 'upload-step',
    knowledge: 'knowledge-step'
  };
  for (const [s, btnId] of Object.entries(subMap)) {
    const b = $(btnId);
    if (s === step) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }

  $('profile-subnav').hidden =
    !['profile', 'preferences', 'knowledge'].includes(step) || !state.onboardingStarted;
  $('upload-step').hidden = true;
  $('data-tools').hidden = !state.onboardingStarted || step !== 'settings';
  for (const [nav, active] of Object.entries({
    'nav-profile': ['profile', 'preferences', 'knowledge'].includes(step),
    'nav-resumes': step === 'upload',
    'nav-settings': step === 'settings',
    'nav-history': step === 'history'
  })) {
    if (active) $(nav).setAttribute('aria-current', 'page');
    else $(nav).removeAttribute('aria-current');
  }
  app.classList.toggle(
    'is-onboarding',
    firstRun
  );
  updateMinimizedSummary();
}

function render(draft = state.knowledge || blankKnowledge()) {
  const form = $<HTMLFormElement>('profile');
  const quick = !!pending || !state.onboardingStarted;
  form.oninput = form.onchange = form.onclick = null;
  draft = reconcileReview(structuredClone(draft));
  readProfile = editor(form, draft, quick);
  const heading = $('profile-section').querySelector('h2')!;
  const desc = $('profile-section').querySelector('p')!;
  heading.textContent = quick
    ? pending
      ? 'Review imported details'
      : 'Create your profile'
    : 'Your profile';
  desc.textContent = pending
    ? 'Review your profile and edit any details before you click Learn.'
    : quick ? 'Add your contact details and save your profile.' : 'Open a section to review or edit your details.';
  const uploadHeading = $('upload-section').querySelector('h1')!;
  uploadHeading.textContent = state.onboardingStarted ? 'Resumes & sources' : 'Start with your resume';
  $('skip-resume').parentElement!.hidden = !!state.onboardingStarted;
  $('upload-section').classList.toggle('upload-card', true);
  const prefs = form.querySelector<HTMLDetailsElement>('[data-preferences]')!;
  prefs.open = false;
  $('preferences').replaceChildren();
  if (!quick) {
    prefs.open = true;
    $('preferences').append(prefs);
  }
  const prefActions = document.createElement('div');
  prefActions.className = 'actions-row actions-row-start';
  const savePrefs = document.createElement('button');
  savePrefs.textContent = 'Save preferences';
  prefActions.append(savePrefs);
  $('preferences').append(prefActions);
  const claims = pendingClaims(draft);
  const pendingCount = claims.length;
  $('review-imports').hidden = !pendingCount;
  const submitRow = document.createElement('div');
  submitRow.className = 'actions-row sticky-save-row';
  const button = document.createElement('button');
  button.id = 'save-profile-btn';
  button.className = quick ? 'btn-save-dirty' : 'btn-save-clean';
  button.textContent = pendingCount
    ? 'Save without confirming imports'
    : quick
      ? 'Save & finish'
      : 'Save profile';
  if (pendingCount || pending) {
    const notice = document.createElement('p');
    notice.className = 'pending-notice';
    notice.textContent = pendingCount
      ? claims.every(canLearnClaim) ? 'Check the imported details in each section.' : 'Uncertain details stay pending until you edit them.'
      : 'Review your changes before saving.';
    form.prepend(notice);
    const learn = document.createElement('button');
    learn.type = 'button';
    learn.id = 'learn-profile';
    learn.textContent = 'Learn';
    learn.onclick = () => {
      if (form.reportValidity()) reviewProfile(readProfile, (paths) => persistProfile(true, paths));
    };
    button.classList.add('btn-ghost', 'btn-sm');
    submitRow.append(learn);
  }
  submitRow.append(button);
  form.append(submitRow);
  dirty = false;
  const markDirty = () => {
    dirty = true;
    button.classList.remove('btn-save-clean');
    button.classList.add('btn-save-dirty');
  };
  $('preferences').oninput = $('preferences').onchange = markDirty;
  form.oninput = markDirty;
  form.onchange = markDirty;
  form.onclick = (event) => {
    if (event.target instanceof Element && event.target.closest('button[type=button]:not(#learn-profile)'))
      markDirty();
  };
  $('documents').replaceChildren();
  for (const doc of state.documents) {
    const details = document.createElement('details');
    details.className = 'doc-item';
    const summary = document.createElement('summary');
    summary.textContent = doc.name;
    const body = document.createElement('div');
    body.className = 'doc-item-body';
    const row = document.createElement('div');
    row.className = 'actions-row actions-row-start';
    const original = document.createElement('button');
    original.type = 'button';
    original.className = 'btn-secondary btn-sm';
    original.textContent = 'Download original resume';
    original.onclick = async () => {
      try {
        const file = await getOriginal(doc.id);
        if (!file) {
          status(
            'Original file unavailable for this older import. Import the same resume again to preserve it.'
          );
          return;
        }
        download(file, doc.name);
      } catch (e) {
        status(String(e));
      }
    };
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'danger btn-sm';
    del.textContent = 'Delete source';
    del.onclick = async () => {
      try {
        if (
          Object.values(state.evidence).includes(doc.id) ||
          Object.values(state.knowledge?.provenance || {}).some((e) =>
            e.sourceId === doc.id || e.otherSources?.some(other => other.sourceId === doc.id))
        ) {
          status('Remove or edit profile facts referencing this source first.');
          return;
        }
        const currentDraft = readProfile();
        const next = { ...state, documents: state.documents.filter((d) => d.id !== doc.id) };
        await save(next);
        state = next;
        await deleteOriginal(doc.id);
        await deleteResumeIntelligenceIfUnused(doc.hash, next.documents);
        render(currentDraft);
      } catch (e) {
        status(String(e));
      }
    };
    if (doc.pendingReview || doc.interpretationFailed) {
      const resume = document.createElement('button');
      resume.textContent = doc.interpretationFailed ? 'Retry extraction' : 'Continue review';
      resume.onclick = () => void importFile(doc);
      row.append(resume);
    }
    if (doc.text) {
      const recover = document.createElement('button');
      recover.textContent = 'Review saved extraction';
      recover.onclick = () => void importFile(doc, true);
      row.append(recover);
    }
    row.append(original, del);
    body.append(row);
    if (import.meta.env.MODE === 'diagnostics') {
      const pre = document.createElement('pre');
      pre.className = 'extraction-debug';
      pre.textContent =
        (doc.text || '') +
        '\n\nLinks:\n' +
        (doc.links || []).join('\n') +
        '\n\nWarnings:\n' +
        (doc.warnings || []).join('\n');
      body.append(pre);
    }
    details.append(summary, body);
    $('documents').append(details);
  }
  $('repository-suggestions').replaceChildren();
  const repositories = [
    ...new Set(
      [
        ...draft.links.filter((l) => l.type === 'Repository').map((l) => l.url),
        ...draft.projects.map((p) => p.repository)
      ].filter(Boolean)
    )
  ];
  for (const url of repositories) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-secondary btn-sm';
    b.textContent = url;
    b.onclick = () => {
      $<HTMLInputElement>('repository').value = url;
    };
    $('repository-suggestions').append(b);
  }
  if (!value('repository') && repositories.length) $<HTMLInputElement>('repository').value = repositories[0];
  $<HTMLTextAreaElement>('additional-notes').value = state.additionalNotes || '';
  $('projects').replaceChildren();
  for (const project of state.projects) {
    const item = document.createElement('div');
    item.className = 'project-item';
    const title = document.createElement('p');
    title.textContent = project.report.title;
    const row = document.createElement('div');
    row.className = 'actions-row';
    row.style.marginTop = '0';
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'btn-secondary btn-sm';
    edit.textContent = 'Edit copy';
    edit.onclick = () => {
      $<HTMLTextAreaElement>('report').value = JSON.stringify(project.report, null, 2);
    };
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'danger btn-sm';
    del.textContent = 'Delete project';
    del.onclick = async () => {
      try {
        const currentDraft = readProfile();
        const next = { ...state, projects: state.projects.filter((p) => p.id !== project.id) };
        await save(next);
        state = next;
        render(currentDraft);
      } catch (e) {
        status(String(e));
      }
    };
    row.append(edit, del);
    item.append(title, row);
    $('projects').append(item);
  }
  void storageBytes().then((bytes) => {
    if (bytes !== null) $('storage-info').textContent = `Local storage used: ${(bytes / 1024).toFixed(1)} KB`;
  });
}

async function persistProfile(advance: boolean, confirmed?: string[]) {
  if (processing) throw Error('Wait for extraction to finish.');
  if (saving) throw Error('Wait for saving to finish.');
  saving = true;
  try {
    const wasOnboarded = state.onboardingStarted;
    const knowledge = knowledgeSchema.parse(readProfile());
    reconcileReview(knowledge, confirmed);
    const next = {
      ...state,
      knowledge,
      onboardingStarted: true,
      profile: { ...state.profile, name: knowledge.name, email: knowledge.email, phone: knowledge.phone },
      documents: state.documents.map((doc) => doc.id === pending?.id ? { ...doc, pendingReview: false } : doc)
    };
    await save(next);
    state = next;
    pending = undefined;
    $('review').replaceChildren();
    render();
    if (advance) show(confirmed || !wasOnboarded ? 'detect' : 'profile');
    status('Profile saved locally. You can edit it at any time.');
  } finally {
    saving = false;
  }
}

$('profile').addEventListener('submit', (e) => {
  e.preventDefault();
  void persistProfile(true).catch((e) => status(String(e)));
});
$('preferences').addEventListener('submit', (e) => {
  e.preventDefault();
  void persistProfile(false)
    .then(() => {
      show('knowledge');
      status('Preferences saved locally.');
    })
    .catch((e) => status(String(e)));
});
for (const step of ['upload', 'preferences', 'knowledge'])
  action(step + '-step', () => {
    if (processing) return;
    if (pending && step !== 'upload') {
      show('profile');
      status('Approve and save the reviewed profile before continuing.');
      return;
    }
    show(step);
  });
action('profile-details-step', () => {
  if (processing) return;
  show('profile');
});
action('setup-continue', async () => {
  connection = await aiStatus();
  if (connection.unlocked) show('upload');
});
action('skip-resume', () => { if (connection?.unlocked) show('profile'); });
action('start-assistant', () => {
  firstRun = false;
  show('detect');
  void scanner.scan();
});
action('skip-preferences', () => show('knowledge'));
action('save-notes', async () => {
  const next = { ...state, additionalNotes: value('additional-notes') };
  await save(next);
  state = next;
  status('Additional notes saved locally.');
});
const dropzone = $('dropzone');
for (const evt of ['dragenter', 'dragover'])
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragging');
  });
for (const evt of ['dragleave', 'drop'])
  dropzone.addEventListener(evt, () => {
    dropzone.classList.remove('is-dragging');
  });

async function importFile(file: File | Source, localReview = false) {
  const input = $<HTMLInputElement>('document');
  if (processing || saving) {
    status('Wait for the current operation to finish before importing another resume.');
    input.value = '';
    return;
  }
  if (pending) {
    status('Save the current reviewed profile before importing another resume.');
    input.value = '';
    show('profile');
    return;
  }
  const previousDraft = readProfile();
  const hadEdits = dirty;
  processing = true;
  input.disabled = true;
  show('upload');
  const progress = extractionProgress();
  const { signal, stage } = progress;
  updateProgress(2);
  status('Reading the original resume…');
  try {
    const active = await aiStatus();
    if (!localReview && (!active.unlocked || !active.provider || active.revision !== connection?.revision)) {
      connection = active;
      show('settings');
      status('Connect or unlock your provider before importing a resume.');
      return;
    }
    stage(30);
    const bytes = file instanceof File ? await readDocumentBytes(file) : undefined;
    const existing = state.documents.find(doc => doc.hash === (file instanceof File ? bytes!.hash : file.hash));
    const source = existing || (file instanceof File ? { ...await extract(file, bytes), pendingReview: true } : file);
    signal.throwIfAborted();
    if (file instanceof File && (!existing || !(await getOriginal(source.id)))) await saveOriginal(source.id, file);
    if (!localReview && existing && !existing.pendingReview && !existing.interpretationFailed &&
        await getResumeIntelligence(existing.hash, existing.normalizedText || existing.text)) {
      await recordUsage('resume:' + existing.hash, { extractionHits: 1 });
      show('profile');
      status('Duplicate document. Original file preserved and saved profile unchanged.');
      return;
    }
    if (!existing) {
      const next = { ...state, documents: [...state.documents, source] };
      await save(next);
      state = next;
    }
    signal.throwIfAborted();
    const parsed = recognize(source.normalizedText || source.text, source.links, source.id);
    for (const evidence of Object.values(parsed.knowledge.provenance)) {
      evidence.method = 'parser';
      evidence.sourceHash = source.hash;
      evidence.explicit ??= !!evidence.excerpt && (
        (source.normalizedText || source.text).includes(evidence.excerpt) || source.links.includes(evidence.excerpt)
      );
      evidence.uncertain ??= !evidence.explicit;
    }
    const base = previousDraft;
    const merged = mergeKnowledge(base, parsed.knowledge);
    let explanation = '';
    let interpretedSuccessfully = false;
    if (!localReview) stage(50);
    try {
      const intel = await navigator.locks.request('applyzen-resume-' + source.hash, { signal }, async () => {
        const cached = await getResumeIntelligence(source.hash, source.normalizedText || source.text);
        if (cached) {
          await recordUsage('resume:' + source.hash, { extractionHits: 1 });
          return cached;
        }
        if (localReview || !active.provider || !active.unlocked) throw Error('Showing the available local extraction.');
        status('Interpreting resume with ' + providerDisplayName(active.provider) + '…');
        const response = await requestResumeInterpretation(source, active.revision, signal, () => stage(70));
        signal.throwIfAborted();
        const record = { version: 1 as const, hash: source.hash, sourceId: source.id,
          result: response.result, provider: active.provider, model: active.model, revision: active.revision,
          truncated: response.truncated, createdAt: new Date().toISOString() };
        await saveResumeIntelligence(record);
        return record;
      });
      stage(90);
      const interpreted = mergeResumeSuggestions(blankKnowledge(), intel.result, source);
      // Model row indices are local to this document. Merge into the saved profile only after grouping.
      const fallback = parsed.knowledge;
      const draft = combineExtractions(interpreted, fallback);
      // Preserve deterministic parser provenance on exact-matching identity/location scalars so
      // the displayed source reflects the independent local match.
      const normEq = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
      for (const key of ['name', 'firstName', 'middleName', 'lastName', 'email', 'phone'] as const) {
        const fbVal = fallback[key] || '';
        const fbEv = fallback.provenance[key];
        if (fbVal && fbEv?.origin === 'resume-extracted' && !draft.knowledge.provenance[key]?.uncertain && normEq(draft.knowledge[key] || '', fbVal)) {
          draft.knowledge.provenance[key] = fbEv;
        }
      }
      for (const part of ['country', 'state', 'city', 'postalCode', 'street'] as const) {
        const fbVal = fallback.location[part];
        const fbEv = fallback.provenance[`location.${part}`] || fallback.provenance.location;
        if (fbVal && fbEv?.origin === 'resume-extracted' && !draft.knowledge.provenance[`location.${part}`]?.uncertain && normEq(draft.knowledge.location[part], fbVal)) {
          draft.knowledge.provenance[`location.${part}`] = fbEv;
          if (draft.knowledge.provenance.location?.origin === 'ai-generated') {
            draft.knowledge.provenance.location = fbEv;
          }
        }
      }
      const reviewed = mergeKnowledge(base, draft.knowledge);
      merged.knowledge = reviewed.knowledge;
      merged.conflicts.push(...draft.conflicts, ...reviewed.conflicts);
      explanation = [intel.truncated ? 'AI reviewed the first portion of this resume.' : '',
        ...intel.result.warnings, 'Review the extracted facts in your profile before clicking Learn.'].filter(Boolean).join(' ');
      source.interpretationFailed = false;
      interpretedSuccessfully = true;
    } catch (error) {
      signal.throwIfAborted();
      if (!localReview) source.interpretationFailed = true;
      explanation = localReview ? 'Review the local extraction. No new AI request was made.' : (error instanceof Error ? error.message : 'AI interpretation failed.') +
        ' Your original is saved. Retry from Resumes or review the local extraction.';
    }
    // Never restore a stale profile or a source deleted while the request was in flight.
    const latest = await load();
    if (!latest.documents.some(d => d.id === source.id)) throw Error('This resume has been removed.');
    if (latest.updatedAt !== state.updatedAt)
      throw Error('The profile changed while importing. Reopen the saved extraction from Resumes.');
    state = { ...latest, documents: latest.documents.map(doc => doc.id === source.id ? source : doc) };
    await save(state);
    signal.throwIfAborted();
    pending = source;
    render(knowledgeSchema.parse(merged.knowledge));
    $('review').replaceChildren();
    const extractionWarnings = [...source.warnings, ...parsed.warnings];
    if (extractionWarnings.length) {
      const warnings = document.createElement('p');
      warnings.className = 'review-warning';
      warnings.textContent = extractionWarnings.join(' ');
      $('review').append(warnings);
    }
    if (import.meta.env.MODE === 'diagnostics') {
      const debug = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = 'Extracted text and source details';
      const original = document.createElement('pre');
      original.textContent =
        (source.originalText || source.text) + '\n\nEmbedded links:\n' + source.links.join('\n');
      const area = document.createElement('textarea');
      area.id = 'extracted';
      area.setAttribute('aria-label', 'Normalized extracted text');
      area.readOnly = true;
      area.value = source.normalizedText || source.text;
      debug.className = 'extraction-debug';
      debug.append(summary, original, area);
      $('review').append(debug);
    }
    if (merged.conflicts.length) {
      const conflict = document.createElement('p');
      conflict.className = 'review-warning';
      conflict.textContent = 'Conflicting saved values preserved: ' + merged.conflicts.join(', ');
      $('review').append(conflict);
    }
    if (!source.text.trim()) {
      const message = document.createElement('p');
      message.className = 'review-warning';
      message.textContent = 'No readable text. Enter your details or import a searchable copy after OCR.';
      $('review').append(message);
    }
    if (source.interpretationFailed) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry AI extraction';
      retry.onclick = () => {
        if (processing || saving) return;
        // Keep corrections made during a failed pass. Unedited parser guesses must not
        // become saved facts that would take precedence over the successful interpretation.
        const draft = readProfile();
        const edited = Object.entries(draft.provenance).some(([path, e]) =>
          e.sourceId === source.id && e.origin === 'user-reviewed' &&
          base.provenance[path]?.origin !== 'user-reviewed');
        pending = undefined;
        if (!edited) render(base);
        void importFile(source);
      };
      $('review').append(retry);
    }
    show('profile');
    status(explanation);
    if (interpretedSuccessfully && source.text.trim()) stage(100);
  } catch (e) {
    pending = undefined;
    render(previousDraft);
    dirty = hadEdits;
    show('upload');
    status(signal.aborted ? 'Extraction cancelled. You can retry from Resumes or choose a file again.'
      : 'Import failed: ' + (e instanceof Error && e.name === 'Error' ? e.message : 'Could not prepare the profile. Retry from Resumes.'));

  } finally {
    processing = false;
    input.disabled = false;
    input.value = '';
    progress.finish();
  }
}

$('document').addEventListener('change', () => {
  const file = $<HTMLInputElement>('document').files?.[0];
  if (file) void importFile(file);
});
action('prompt', () => {
  $<HTMLTextAreaElement>('prompt-output').value = projectPrompt(value('repository'), value('context'));
});
action('copy', async () => {
  await navigator.clipboard.writeText(value('prompt-output'));
  status('Prompt copied.');
});
action('approve-project', async () => {
  const report = reportSchema.parse(JSON.parse(value('report')));
  const existing = state.projects.find((p) => p.report.repository === report.repository);
  const project = {
    id: existing?.id || crypto.randomUUID(),
    report,
    origin: value('report-origin') as 'user-provided' | 'ai-generated-and-user-approved',
    approvedAt: new Date().toISOString()
  };
  const currentDraft = readProfile();
  const next = { ...state, projects: [...state.projects.filter((p) => p.id !== project.id), project] };
  await save(next);
  state = next;
  render(currentDraft);
  status('Reviewed project saved.');
});
action('export', async () => {
  const approvedAnswers = await (await import('../storage/answer-repository')).approvedAnswers();
  const stored = await chrome.storage.local.get(['applypilotApplicationSessions', 'applypilotHistory']);
  const blob = new Blob(
    [
      JSON.stringify(
        {
          ...state,
          approvedAnswers,
          applicationSessions: stored.applypilotApplicationSessions || [],
          applicationHistory: stored.applypilotHistory || []
        },
        null,
        2
      )
    ],
    { type: 'application/json' }
  );
  download(blob, 'applyzen-data.json');
});
action('delete', async () => {
  if (!confirm('Permanently delete all ApplyZen data in this browser?')) return;
  await scanner.prepareForDataDeletion();
  await aiRemove();
  await clearOriginals();
  await clear();
  state = emptyState();
  pending = undefined;
  firstRun = true;
  connection = undefined;
  $('review').replaceChildren();
  for (const id of ['report', 'context', 'repository', 'prompt-output']) $<HTMLInputElement>(id).value = '';
  render();
  show('upload');
  status('All local candidate data deleted. Exported files are unaffected.');
});
$<HTMLTextAreaElement>('report').value = JSON.stringify(
  {
    title: '',
    repository: 'https://github.com/',
    overview: '',
    functionality: [],
    technologies: [],
    architecture: '',
    implementation: '',
    decisions: [],
    challenges: [],
    security: '',
    performance: '',
    testing: '',
    limitations: [],
    personalContributions: [],
    sources: [{ path: 'README.md', claim: '' }]
  },
  null,
  2
);

let latestScannerState: import('./application/application-controller').ScannerStateSnapshot = {
  sessionActive: false,
  phase: 'idle',
  title: 'ApplyZen',
  company: '',
  completed: 0,
  remaining: 0
};
let preMinimizeScrollY = 0;

function updateMinimizedSummary() {
  const pill = $('minimized-status-pill');
  const meta = $('minimized-meta');
  const title = $('minimized-title');
  const subtitle = $('minimized-subtitle');
  const progress = $('minimized-progress');
  const fill = $('minimized-progress-fill');
  const scanBtn = $('minimized-scan-btn');
  const note = $('minimized-note');

  const s = latestScannerState;
  const total = s.completed + s.remaining;
  const pct = total ? Math.round((100 * s.completed) / total) : 0;
  note.textContent = s.sessionActive
    ? 'Monitoring stays active while minimized. Browser side-panel width is controlled by the browser.'
    : 'Browser side-panel width is controlled by the browser.';

  if (s.phase === 'submitted') {
    pill.className = 'pill-ok';
    pill.textContent = 'Submitted';
    title.textContent = s.title || 'Application submitted';
    subtitle.textContent = s.company || 'Confirmation recorded';
    meta.textContent = '';
    progress.hidden = true;
    scanBtn.hidden = true;
    return;
  }
  if (s.phase === 'unconfirmed') {
    pill.className = 'pill-warn';
    pill.textContent = 'Unconfirmed';
    title.textContent = s.title || 'Check submission';
    subtitle.textContent = s.company || 'Check the webpage directly';
    meta.textContent = '';
    progress.hidden = true;
    scanBtn.hidden = true;
    return;
  }
  if (s.phase === 'submission-failed') {
    pill.className = 'pill-danger';
    pill.textContent = 'Failed';
    title.textContent = s.title || 'Submission failed';
    subtitle.textContent = 'Review on the website before retrying';
    meta.textContent = '';
    progress.hidden = true;
    scanBtn.hidden = true;
    return;
  }
  if (s.sessionActive) {
    pill.className =
      s.phase === 'validation-failed'
        ? 'pill-danger'
        : s.phase === 'navigating' || s.phase === 'submitting' || s.phase === 'scanning'
          ? 'pill-info'
          : 'pill-ok';
    pill.textContent =
      s.phase === 'validation-failed'
        ? 'Needs attention'
        : s.phase === 'navigating'
          ? 'Navigating…'
          : s.phase === 'submitting'
            ? 'Submitting…'
            : s.phase === 'scanning'
              ? 'Scanning…'
              : 'Active';
    title.textContent = s.title || 'Active application';
    subtitle.textContent = s.company || (total ? `${s.completed} of ${total} completed` : 'Monitoring page');
    meta.textContent = total ? `${s.completed} done · ${s.remaining} left · ${pct}%` : '';
    progress.hidden = !total;
    progress.setAttribute('aria-valuenow', String(pct));
    fill.style.width = `${pct}%`;
    scanBtn.hidden = true;
    return;
  }
  const sectionLabels: Record<string, string> = {
    upload: 'Resumes & sources',
    profile: 'Your profile',
    preferences: 'Job preferences',
    knowledge: 'Additional knowledge',
    settings: 'Settings',
    history: 'Application history',
    detect: 'Ready to scan'
  };
  pill.className = 'pill-muted';
  pill.textContent = state.onboardingStarted ? 'Idle' : 'Setup';
  title.textContent = state.onboardingStarted ? 'ApplyZen Workspace' : 'Finish setup';
  subtitle.textContent = `Viewing: ${sectionLabels[currentStep] || 'Workspace'} · No active application`;
  meta.textContent = '';
  progress.hidden = true;
  scanBtn.hidden = !state.onboardingStarted;
}

const allowedPanels = new Set([
  'detect',
  'profile',
  'preferences',
  'knowledge',
  'upload',
  'settings',
  'history'
]);
const shouldAutoActivate =
  state.onboardingStarted &&
  (isExpandedView ? explicitActivate : !initialViewParam || initialViewParam === 'detect');
const scanner = mountScanner(
  $('scanner-root'),
  {
    getKnowledge: () => (readProfile ? readProfile() : state.knowledge || blankKnowledge()),
    getLatestDocument: () => state.documents.filter(d => !d.pendingReview).at(-1),
    getDocumentsCount: () => state.documents.filter(d => !d.pendingReview).length,
    getPendingImportsCount: () =>
      pendingClaims(readProfile ? readProfile() : state.knowledge || blankKnowledge()).length,
    targetTabId: paramTabId,
    autoActivate: shouldAutoActivate,
    onSiteAccessChanged: () => void refreshAccess(),
    onOpenHistory: () => {
      show('history');
      void renderHistory();
    },
    onNavigate: (screen) => {
      if (screen === 'history') {
        show('history');
        void renderHistory();
      } else if (screen === 'settings') {
        show('settings');
        void settingsReady.then(() => Promise.all([renderHistory(), refreshAccess()]));
      } else if (allowedPanels.has(screen)) {
        show(screen);
      }
    },
    onStateChange: (snapshot) => {
      latestScannerState = snapshot;
      updateMinimizedSummary();
    },
    isExpandedView
  },
  (message) => {
    if (currentStep === 'detect') {
      if (!message) {
        status('');
        return;
      }
      if (
        /^(Found |Auto-filled )/.test(message) ||
        message === 'Application submitted successfully.' ||
        scanner.getPhase() === 'submission-failed'
      ) {
        const curStatus = $('status').textContent || '';
        if (
          curStatus === 'Checking the next page…' ||
          curStatus === 'Stopped. ApplyZen is inactive on this page.' ||
          message === 'Application submitted successfully.' ||
          scanner.getPhase() === 'submission-failed'
        ) {
          status('');
        }
      } else {
        status(message);
      }
    }
  }
);

action('open-profile-btn', () => {
  if (processing) return;
  show('profile');
});
action('back-to-app-btn', () => {
  if (processing) return;
  if (pending) {
    show('profile');
    status('Save the reviewed profile before returning to the application.');
    return;
  }
  show('detect');
});

action('review-imports', () => show('profile'));
action('nav-profile', () => show('profile'));
action('nav-resumes', () => show('upload'));
action('nav-settings', async () => {
  show('settings');
  await settingsReady;
  await Promise.all([renderHistory(), refreshAccess()]);
});
action('nav-history', () => {
  show('history');
  void renderHistory();
});
const refreshAccess = mountAccessSettings(scanner);
const settingsReady = initSettings(refreshAccess, (next) => {
  connection = next;
  $<HTMLButtonElement>('setup-continue').disabled = !next.unlocked;
  $('resume-sharing').textContent = next.unlocked
    ? 'Choosing a file can send extracted resume text to ' + providerDisplayName(next.provider) + ' for interpretation. Redacted text can still include names and work history.' +
      (next.provider === 'gemini' ? ' Use a billing-enabled Gemini API project.' : '')
    : 'Connect a provider in Settings to interpret a new resume.';
}).catch(() =>
  status('Unable to load settings. Reopen ApplyZen.')
);

const expand = $<HTMLButtonElement>('open-full-view');
const collapse = $('collapse-panel-btn');
if (isExpandedView) {
  expand.title = 'Return to side panel';
  expand.setAttribute('aria-label', expand.title);
  expand.innerHTML = ICON_COLLAPSE;
}

function setMinimized(minimized: boolean) {
  if (minimized === app.classList.contains('is-minimized')) return;
  if (minimized) {
    preMinimizeScrollY = window.scrollY;
    updateMinimizedSummary();
  }
  app.classList.toggle('is-minimized', minimized);
  $('minimized-bar').hidden = !minimized;
  collapse.setAttribute('aria-expanded', String(!minimized));
  collapse.title = minimized ? 'Hide workspace' : 'Minimize workspace';
  collapse.setAttribute('aria-label', collapse.title);
  collapse.innerHTML = ICON_MINIMIZE;
  if (!minimized) {
    window.scrollTo(0, preMinimizeScrollY);
  }
}

action('collapse-panel-btn', async () => {
  if (!app.classList.contains('is-minimized')) {
    setMinimized(true);
    return;
  }
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id !== undefined) {
    await scanner.suspendForCollapse();
    await chrome.tabs.remove(tab.id);
    return;
  }
  const { id } = await chrome.windows.getCurrent();
  if (id !== undefined && chrome.sidePanel?.close) {
    await scanner.suspendForCollapse();
    await chrome.sidePanel.close({ windowId: id });
  } else window.close();
});
action('minimized-expand-btn', () => {
  setMinimized(false);
});
action('minimized-scan-btn', () => {
  setMinimized(false);
  show('detect');
  void scanner.scan();
});

action('open-full-view', async () => {
  const tabId = scanner.getTargetTabId();
  const isActive = scanner.isActive();
  const panelParam = allowedPanels.has(currentStep) ? currentStep : 'detect';
  expand.disabled = true;
  try {
    if (isExpandedView) {
      let targetTab = tabId;
      let opening: Promise<void> | undefined;
      if (targetTab !== undefined && chrome.sidePanel?.open) {
        opening = chrome.sidePanel.open({ tabId: targetTab });
      } else if (chrome.sidePanel?.open) {
        const currentWin = await chrome.windows?.getCurrent().catch(() => undefined);
        if (currentWin?.id !== undefined) opening = chrome.sidePanel.open({ windowId: currentWin.id });
      }
      if (!opening) {
        status('Side panel unavailable in this browser. Continue in this tab.');
        return;
      }
      await opening;
      await scanner.suspendForCollapse();
      if (targetTab !== undefined) await chrome.tabs.update(targetTab, { active: true }).catch(() => {});
      window.close();
      return;
    }

    await scanner.suspendForCollapse();
    const base = chrome.runtime.getURL('index.html');
    const params = new URLSearchParams({ view: 'full' });
    if (tabId !== undefined) params.set('tabId', String(tabId));
    if (panelParam !== 'detect') params.set('panel', panelParam);
    if (isActive && tabId !== undefined) params.set('activate', '1');
    const fullUrl = `${base}?${params.toString()}`;

    const allTabs = await chrome.tabs.query({}).catch(() => [] as chrome.tabs.Tab[]);
    const existing = allTabs.find((t) => {
      if (!t.url || !t.url.startsWith(base)) return false;
      try {
        return new URL(t.url).searchParams.get('view') === 'full';
      } catch {
        return false;
      }
    });
    if (existing?.id !== undefined) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId !== undefined && chrome.windows?.update) {
        await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
      }
      void chrome.runtime
        .sendMessage({
          type: 'applypilot:sync-view',
          panel: panelParam,
          tabId: isActive ? tabId : undefined,
          activate: isActive && tabId !== undefined
        })
        .catch(() => {});
      window.close();
      return;
    }

    await chrome.tabs.create({ url: fullUrl, active: true });
    window.close();
  } finally {
    expand.disabled = false;
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (!isExpandedView || msg?.type !== 'applypilot:sync-view') return false;
  setMinimized(false);
  const nextPanel = typeof msg.panel === 'string' && allowedPanels.has(msg.panel) ? msg.panel : 'detect';
  show(nextPanel);
  if (nextPanel === 'history') void renderHistory();
  if (nextPanel === 'settings')
    void settingsReady.then(() => Promise.all([renderHistory(), refreshAccess()]));
  if (msg.activate && typeof msg.tabId === 'number') {
    if (!scanner.isActive() || scanner.getTargetTabId() !== msg.tabId) {
      void scanner.scan(msg.tabId);
    } else {
      scanner.refresh();
    }
  }
  return false;
});

window.addEventListener('pagehide', () => {
  void scanner.suspendForCollapse();
});

render();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.candidate?.newValue) return;
  // Refresh clean profile editors after learning or an edit in another view.
  // A stale open draft is protected by the compare-before-write check.
  const canRefresh = () => !processing && !saving && !dirty && !pending &&
    !document.querySelector('dialog[open]') && currentStep !== 'knowledge';
  if (!canRefresh()) return;
  const previous = state.updatedAt;
  void load().then(latest => {
    if (canRefresh() && previous === state.updatedAt && latest.updatedAt !== previous) {
      state = latest;
      render();
    }
  }).catch(() => status('Could not reload your saved profile.'));
});
await settingsReady;
const initialDefault = !state.onboardingStarted
  ? connection?.unlocked || state.documents.length ? 'upload' : 'settings'
  : initialViewParam && allowedPanels.has(initialViewParam)
    ? initialViewParam
    : 'detect';
show(initialDefault);
if (initialDefault === 'history') void renderHistory();
if (initialDefault === 'settings')
  void settingsReady.then(() => Promise.all([renderHistory(), refreshAccess()]));
