import {approvedAnswers,answerKey,remember} from './answers';
import {load} from './storage';
import type { FormScanResult } from './fields';
import { getOriginal, download } from './files';
import type { Knowledge } from './knowledge';
import { buildFillPlan, type FillPayloadItem, type FillPlanItem, type FillResultItem } from './match';
import type { Source } from './model';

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
    if (u.protocol === 'chrome:' || u.protocol === 'chrome-extension:' || u.protocol === 'edge:') return `${u.protocol}//`;
    return u.hostname;
  } catch {
    return 'this page';
  }
}

export function mountScanner(
  container: HTMLElement,
  ctx: ScannerContext,
  onStatus: (msg: string) => void
) {
  const drafts=new Map<string,string>();
  const validationErrors=new Map<string,string>();
  const outcomes=new Map<string,{value:string;ok:boolean;reason?:string}>();
  const attempted=new Set<string>();
  const activeFills=new Set<string>();
  let continuous=false;let filling=false;let applicationUrl='';
  function isBusy(){return filling||activeFills.size>0;}
  function scheduleContinuous(){if(continuous&&!isBusy())setTimeout(()=>{if(continuous&&!isBusy())void runAutofill(true);},250);}
  function endSession(){continuous=false;attempted.clear();outcomes.clear();drafts.clear();validationErrors.clear();}

  let answers:Awaited<ReturnType<typeof approvedAnswers>>={};
  let savedState:Awaited<ReturnType<typeof load>>|undefined;
  let activeFrameId=0;
  let latestScan: FormScanResult | undefined;
  let plan: FillPlanItem[] = [];
  let activeTabId: number | undefined;
  let lastFillCount = 0;
  let filledOnce = false;

  const permBanner = document.createElement('div');
  permBanner.className = 'review-warning';
  permBanner.hidden = true;
  const permText = document.createElement('p');
  permText.style.margin = '0 0 8px';
  const permBtn = document.createElement('button');
  permBtn.type = 'button';
  permBtn.className = 'btn-sm';
  permBtn.textContent = 'Enable job-site access';
  permBtn.onclick = async () => {
    try {
      const granted = await chrome.permissions.request({ origins: ['http://*/*', 'https://*/*'] });
      if (granted) {
        permBanner.hidden = true;
        void scanActiveTab(false);
      } else {
        onStatus('Enable Site access → On all sites in chrome://extensions → ApplyPilot → Details.');
      }
    } catch (e) {
      onStatus(e instanceof Error ? e.message : String(e));
    }
  };
  permBanner.append(permText, permBtn);

  const output = document.createElement('div');
  output.id = 'scan-results';
  container.replaceChildren(permBanner, output);

  async function refreshPermissionBanner() {
    try {
      if (!chrome.permissions?.contains) return;
      const has = await chrome.permissions.contains({ origins: ['http://*/*', 'https://*/*'] });
      if (!has) {
        permText.textContent = 'Allow site access so ApplyPilot can detect job forms on any site.';
        permBanner.hidden = false;
      } else {
        permBanner.hidden = true;
      }
    } catch {
      // Ignore in restricted contexts.
    }
  }

  function rebuildPlan(_preserveStatus = false) {
    if (!latestScan) {
      plan = [];
      return;
    }
    const previous = new Map(plan.map(p => [p.key, p]));
    const doc = savedState?.documents.at(-1)||ctx.getLatestDocument();
    const fresh = buildFillPlan(latestScan.fields, savedState?.knowledge||ctx.getKnowledge(), {
      resumeDocId: doc?.id,
      resumeName: doc?.name
    });
    plan = fresh.map(item => {
      const field=latestScan!.fields.find(f=>f.key===item.key)!;
      const remembered=answers[answerKey(field.label,latestScan!.url)];
      if(remembered&&!field.existingValue&&field.status!=='ignored'&&field.status!=='unsupported'){
        item.value=remembered.value;
        item.displayValue=remembered.value;
        item.status=field.options?.length&&!field.options.includes(item.value)?'manual':'ready';
        item.selected=item.status==='ready';
        if(field.options?.includes(item.value))item.matchedOption=item.value;
      }

      const outcome=outcomes.get(item.key);
      if(outcome){
        if(outcome.ok&&field.currentValue===outcome.value){
          drafts.delete(item.key);
          return {...item,value:outcome.value,displayValue:outcome.value,status:'filled',selected:false};
        }
        if(!outcome.ok&&!field.existingValue){
          return {...item,value:outcome.value,displayValue:outcome.value,status:'failed',note:outcome.reason,selected:false};
        }
      }
      const draft=drafts.get(item.key);
      if(draft!==undefined&&(draft===field.currentValue||draft===item.value))drafts.delete(item.key);
      const prev = previous.get(item.key);
      if (prev && item.status === 'ready' && prev.status === 'ready') {
        return { ...item, selected: prev.selected };
      }
      return item;
    });
  }

  async function copyText(text: string, btn: HTMLButtonElement) {
    try {
      await navigator.clipboard.writeText(text);
      const old = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = old; }, 1200);
    } catch {
      onStatus('Could not copy to clipboard.');
    }
  }

  function makeCompactRow(item: FillPlanItem, showEditButton = false): HTMLElement {
    const row = document.createElement('div');
    row.className = `af-row af-compact af-${item.status}`;
    const left = document.createElement('div');
    left.className = 'af-row-left';
    const textWrap = document.createElement('div');
    textWrap.className = 'af-row-text';
    const label = document.createElement('span');
    label.className = 'af-label';
    label.textContent = item.label;
    textWrap.append(label);
    const valText = item.displayValue === 'true' ? 'Yes' : item.displayValue === 'false' ? 'No' : item.displayValue;
    if (valText) {
      const val = document.createElement('span');
      val.className = 'af-value';
      val.textContent = valText;
      textWrap.append(val);
    } else if (item.note) {
      const note = document.createElement('span');
      note.className = 'af-note';
      note.textContent = item.note;
      textWrap.append(note);
    }
    left.append(textWrap);

    const right = document.createElement('div');
    right.className = 'af-row-right';
    if (item.status === 'filled') {
      right.append(pill('Filled', 'pill-ok'));
    } else if (item.status === 'existing') {
      right.append(pill('On page', 'pill-muted'));
      const field = latestScan?.fields.find(f => f.key === item.key);
      if (showEditButton && field && field.type !== 'file' && field.status !== 'ignored' && field.status !== 'unsupported') {
        const val = field.currentValue || item.displayValue;
        if (val.trim()) {
          const saveExisting = document.createElement('button');
          saveExisting.type = 'button';
          saveExisting.className = 'btn-ghost btn-sm';
          saveExisting.textContent = 'Save';
          saveExisting.setAttribute('aria-label', `Save for future applications ${item.label}`);
          saveExisting.onclick = async () => {
            try {
              const url = latestScan!.url;
              let saved = await remember(field, val, url);
              if (!saved) {
                if (!confirm('This differs from your saved information. Replace the saved value? Cancel keeps the saved value.')) return;
                saved = await remember(field, val, url, true);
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
    }
    row.append(left, right);
    return row;
  }

  function makeRow(item: FillPlanItem): HTMLElement {
    const row = document.createElement('div');
    row.className = `af-row af-${item.status}`;
    const field=latestScan?.fields.find(f=>f.key===item.key);

    const left = document.createElement('div');
    left.className = 'af-row-left';

    if (item.status === 'ready') {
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
    const label = document.createElement('span');
    label.className = 'af-label';
    label.textContent = item.label;
    labelLine.append(label);
    if (field?.required) {
      labelLine.append(pill('Required', 'pill-req'));
    }
    textWrap.append(labelLine);

    if (item.displayValue && item.status === 'ready') {
      const val = document.createElement('span');
      val.className = 'af-value';
      val.textContent = item.displayValue==='true'?'Yes':item.displayValue==='false'?'No':item.displayValue;
      textWrap.append(val);
    } else if (item.note && item.status !== 'ready') {
      const note = document.createElement('span');
      note.className = 'af-note';
      note.textContent = item.note;
      textWrap.append(note);
    }
    left.append(textWrap);

    const right = document.createElement('div');
    right.className = 'af-row-right';

    if (validationErrors.has(item.key)) {
      right.append(pill('Invalid', 'pill-danger'));
    } else if (item.status === 'failed') {
      right.append(pill(item.note || 'Manual', 'pill-review'));
    } else if (item.status === 'ready') {
      // Ready rows keep a minimal action footprint (just Copy or Download).
    }

    if (item.isFile && item.fileDocId && (item.status === 'ready' || item.status === 'failed')) {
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
    } else if (item.value && item.status !== 'filled') {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'btn-ghost btn-sm';
      copy.textContent = 'Copy';
      copy.setAttribute('aria-label', `Copy ${item.label}`);
      copy.onclick = () => void copyText(item.value, copy);
      right.append(copy);
    }

    const isCustomOrNeedsInput = item.status === 'missing' || item.status === 'manual' || item.status === 'failed' || (field && (field.canonical === 'openQuestion' || !!answers[answerKey(field.label, latestScan?.url || '')]));
    if(field && isCustomOrNeedsInput && field.status!=='ignored' && field.status!=='unsupported' && field.type!=='file'){
      const options=field.type==='checkbox'?['true','false']:field.options;
      const input=document.createElement(options?.length?'select':field.type==='textarea'||field.canonical==='openQuestion'?'textarea':'input') as HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement;
      if(input instanceof HTMLSelectElement){for(const v of ['',...(options||[])]){const option=document.createElement('option');option.value=v;option.textContent=v===''?'Choose…':v==='true'?'Yes':v==='false'?'No':v;input.append(option);}}
      if(input instanceof HTMLInputElement){
        input.type=field.type==='tel'?'tel':field.type==='email'?'email':field.type==='date'?'date':field.type==='url'||['portfolio','github','linkedin'].includes(field.canonical||'')?'url':'text';
        input.placeholder=`Enter ${item.label.toLowerCase()}…`;
      }
      if(input instanceof HTMLTextAreaElement){
        input.placeholder='Write your response…';
      }
      const baseValue=field.currentValue||item.value;
      const baseLabel=item.value?'Saved or extracted suggestion':'';
      input.setAttribute('aria-label','Answer '+item.label);
      input.value=drafts.get(item.key)??baseValue;
      const errText=validationErrors.get(item.key);
      const stateLabel=document.createElement('small');
      stateLabel.className=errText?'af-error-text':'af-state-label';
      stateLabel.textContent=errText||(drafts.has(item.key)?'Unsaved edit':baseLabel);
      stateLabel.hidden=!stateLabel.textContent;
      input.oninput=()=>{
        validationErrors.delete(item.key);
        if(input.value===baseValue)drafts.delete(item.key);
        else drafts.set(item.key,input.value);
        stateLabel.className='af-state-label';
        stateLabel.textContent=drafts.has(item.key)?'Unsaved edit':baseLabel;
        stateLabel.hidden=!stateLabel.textContent;
      };

      const executeSingleFill = async (persist: boolean) => {
        if (filling || activeFills.has(item.key)) return;
        try {
          const value = input.value;
          if (!input.checkValidity() || !value.trim()) {
            const msg = `Invalid ${item.label}: ${options?.length ? 'Please select ' + options.map(v => v === 'true' ? 'Yes' : v === 'false' ? 'No' : v).join(' or ') + '.' : input.validationMessage || 'Please enter an answer.'}`;
            validationErrors.set(item.key, msg);
            onStatus(msg);
            render();
            return;
          }
          validationErrors.delete(item.key);
          activeFills.add(item.key);
          if (persist) {
            const url = latestScan!.url;
            let saved = await remember(field, value, url);
            if (!saved) {
              if (!confirm('This differs from your saved information. Replace the saved value? Cancel keeps the saved value.')) return;
              saved = await remember(field, value, url, true);
            }
            answers = await approvedAnswers();
            savedState = await load();
          }
          drafts.delete(item.key);
          const response = await chrome.tabs.sendMessage(
            activeTabId!,
            { type: 'applypilot:fill', items: [{ key: item.key, type: field.type, value, matchedOption: options?.includes(value) ? value : undefined }] },
            { frameId: activeFrameId }
          );
          const result = response?.results?.[0];
          outcomes.set(item.key, { value, ok: !!result?.ok, reason: result?.reason });
          item.value = value;
          item.displayValue = value === 'true' ? 'Yes' : value === 'false' ? 'No' : value;
          item.status = result?.ok ? 'filled' : 'failed';
          item.note = result?.ok ? (persist ? 'Saved and filled' : 'Filled for this application') : result?.reason || 'Copy and paste manually';
          const liveItem = plan.find(p => p.key === item.key);
          if (liveItem) Object.assign(liveItem, item);
          if (result?.ok) drafts.delete(item.key);
          if (response?.scan) latestScan = response.scan;
          onStatus(item.note!);
          render();
        } catch (e) {
          onStatus(String(e));
        } finally {
          activeFills.delete(item.key);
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

      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn-sm';
      save.textContent = 'Save & Autofill';
      save.setAttribute('aria-label', 'Save & Autofill ' + item.label);
      save.onclick = () => void executeSingleFill(true);

      btnRow.append(fillOnly, save);
      const editorWrap = document.createElement('div');
      editorWrap.className = 'af-editor';
      editorWrap.append(stateLabel, input, btnRow);
      textWrap.append(editorWrap);
    }
    row.append(left, right);
    return row;
  }

  let fillBtn: HTMLButtonElement | undefined;
  function updateFillButton() {
    if (!fillBtn) return;
    const count = plan.filter(p => p.status === 'ready' && p.selected).length;
    fillBtn.textContent = count > 0 ? `Autofill ${count} field${count === 1 ? '' : 's'}` : 'Autofill selected';
    fillBtn.disabled = count === 0;
  }

  async function locateSubmit() {
    if (!activeTabId) return;
    try {
      const res = (await chrome.tabs.sendMessage(
        activeTabId,
        { type: 'applypilot:focus-submit' },
        { frameId: activeFrameId }
      )) as { ok?: boolean; label?: string } | undefined;
      if (res?.ok) {
        onStatus(`Highlighted "${res.label}" on the page — review everything and click to submit.`);
      } else {
        onStatus('No Submit button is visible yet — click Next step on the page if there are more steps.');
      }
    } catch {
      onStatus('Refresh the page to highlight the Submit button.');
    }
  }

  function render() {
    output.replaceChildren();
    fillBtn = undefined;

    if (!latestScan) {
      const empty = document.createElement('div');
      empty.className = 'af-empty';
      const p = document.createElement('p');
      p.textContent = 'Open a job application page to view and fill your fields.';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'scan-page';
      btn.textContent = 'Scan this application';
      btn.onclick = () => void scanActiveTab(false);
      empty.append(p, btn);
      output.append(empty);
      return;
    }

    const readyItems = plan.filter(p => p.status === 'ready');
    const filledItems = plan.filter(p => p.status === 'filled');
    const failedItems = plan.filter(p => p.status === 'failed');
    const existingItems = plan.filter(p => p.status === 'existing');
    const actionableInputItems = plan.filter(p => {
      if (p.status !== 'missing' && p.status !== 'manual') return false;
      const f = latestScan!.fields.find(fld => fld.key === p.key);
      return !!f && f.status !== 'ambiguous' && f.status !== 'unsupported';
    });

    const completedCount = filledItems.length + existingItems.length;
    const remainingCount = readyItems.length + actionableInputItems.length + failedItems.length;
    const totalCount = completedCount + remainingCount;
    const requiredLeft = [...readyItems, ...actionableInputItems, ...failedItems].filter(p =>
      latestScan!.fields.find(f => f.key === p.key)?.required
    ).length;

    // Aesthetic Hero Summary Card
    const hero = document.createElement('div');
    hero.className = 'af-hero';
    const head = document.createElement('div');
    head.className = 'af-head';
    const titleWrap = document.createElement('div');
    titleWrap.style.minWidth = '0';
    const siteTag = document.createElement('span');
    siteTag.className = 'af-site-tag';
    siteTag.textContent = sanitizeLocation(latestScan.url);
    const title = document.createElement('h2');
    title.className = 'af-title';
    title.textContent = latestScan.title || 'Job application';

    const subtitle = document.createElement('p');
    subtitle.className = 'af-subtitle';
    if (!latestScan.summary.isApplicationForm && !plan.length) {
      subtitle.textContent = 'No job application form detected here.';
    } else if (remainingCount === 0 && completedCount > 0) {
      subtitle.textContent = 'All visible fields completed';
    } else if (readyItems.length > 0 && actionableInputItems.length > 0) {
      subtitle.textContent = `${readyItems.length} ready to fill · ${actionableInputItems.length} left`;
    } else if (readyItems.length > 0) {
      subtitle.textContent = `${readyItems.length} field${readyItems.length === 1 ? '' : 's'} ready to fill`;
    } else if (actionableInputItems.length > 0) {
      subtitle.textContent = `${actionableInputItems.length} field${actionableInputItems.length === 1 ? '' : 's'} left to fill`;
    } else {
      subtitle.textContent = 'Ready when you are';
    }
    titleWrap.append(siteTag, title, subtitle);

    const rescan = document.createElement('button');
    rescan.type = 'button';
    rescan.id = 'scan-page';
    rescan.className = 'btn-secondary btn-sm';
    rescan.textContent = 'Rescan';
    rescan.onclick = () => void scanActiveTab(false);
    head.append(titleWrap, rescan);
    hero.append(head);

    if (totalCount > 0) {
      const meterWrap = document.createElement('div');
      meterWrap.className = 'af-meter-wrap';
      const track = document.createElement('div');
      track.className = 'af-meter-track';
      const fill = document.createElement('div');
      fill.className = remainingCount === 0 ? 'af-meter-fill is-done' : 'af-meter-fill';
      fill.style.width = `${Math.round((completedCount / totalCount) * 100)}%`;
      track.append(fill);
      const counts = document.createElement('div');
      counts.className = 'af-meter-counts';
      counts.textContent = `${completedCount} of ${totalCount} completed · ${remainingCount} left`;
      meterWrap.append(track, counts);
      hero.append(meterWrap);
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
      if (continuous) {
        applicationUrl = latestScan!.url;
        scheduleContinuous();
      }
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

      const readyCard = document.createElement('div');
      readyCard.className = 'af-group';
      const gTitle = document.createElement('div');
      gTitle.className = 'af-group-title';
      gTitle.textContent = `Ready to fill (${readyItems.length})`;
      readyCard.append(gTitle);
      const list = document.createElement('div');
      list.className = 'af-list';
      for (const item of readyItems) list.append(makeRow(item));
      readyCard.append(list);
      output.append(readyCard);
    }

    // Show Ready to Review & Locate Submit card once required fields (and bulk ready fills) are done.
    const readyToSubmit =
      latestScan.summary.isApplicationForm &&
      readyItems.length === 0 &&
      failedItems.length === 0 &&
      requiredLeft === 0 &&
      (filledItems.length > 0 || existingItems.length > 0);
    if (readyToSubmit) {
      const submitCard = document.createElement('div');
      submitCard.className = 'af-submit-card';
      const info = document.createElement('div');
      const h = document.createElement('strong');
      h.textContent = actionableInputItems.length === 0 ? 'All fields completed' : 'Required fields completed';
      const sub = document.createElement('p');
      sub.textContent =
        actionableInputItems.length === 0
          ? 'Review your answers on the page before submitting.'
          : `${actionableInputItems.length} optional question${actionableInputItems.length === 1 ? '' : 's'} left below. Review on the page before submitting.`;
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

    if (failedItems.length > 0) {
      const failCard = document.createElement('div');
      failCard.className = 'af-group';
      const gTitle = document.createElement('div');
      gTitle.className = 'af-group-title';
      gTitle.textContent = `Could not autofill (${failedItems.length})`;
      failCard.append(gTitle);
      const list = document.createElement('div');
      list.className = 'af-list';
      for (const item of failedItems) list.append(makeRow(item));
      failCard.append(list);
      output.append(failCard);
    }

    if (actionableInputItems.length > 0) {
      const needCard = document.createElement('div');
      needCard.className = 'af-group';
      const gTitle = document.createElement('div');
      gTitle.className = 'af-group-title';
      gTitle.textContent = `Fields left (${actionableInputItems.length})`;
      needCard.append(gTitle);
      const list = document.createElement('div');
      list.className = 'af-list';
      for (const item of actionableInputItems) list.append(makeRow(item));
      needCard.append(list);
      output.append(needCard);
    }

    if (filledItems.length > 0) {
      const doneDetails = document.createElement('details');
      doneDetails.className = 'af-completed-details';
      const summary = document.createElement('summary');
      summary.textContent = `Completed (${filledItems.length})`;
      const list = document.createElement('div');
      list.className = 'af-list';
      for (const item of filledItems) list.append(makeCompactRow(item, false));
      doneDetails.append(summary, list);
      output.append(doneDetails);
    }

    if (existingItems.length > 0) {
      const details = document.createElement('details');
      details.className = 'af-existing-details';
      const summary = document.createElement('summary');
      summary.textContent = `Already on page (${existingItems.length})`;
      const list = document.createElement('div');
      list.className = 'af-list';
      for (const item of existingItems) list.append(makeCompactRow(item, true));
      details.append(summary, list);
      output.append(details);
    }
  }

  async function resolveTargetTab(): Promise<chrome.tabs.Tab | undefined> {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.id && (!active.url || /^https?:\/\//i.test(active.url))) {
      return active;
    }
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const webTabs = tabs
      .filter(t => t.id !== undefined && !!t.url && /^https?:\/\//i.test(t.url))
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    return webTabs[0] || active;
  }

  async function scanActiveTab(quiet = false) {
    await refreshPermissionBanner();
    try {
      const tab = await resolveTargetTab();
      if (!tab?.id) {
        if (!quiet) onStatus('Switch to a job application tab and try again.');
        return;
      }
      if (tab.url?.startsWith('file:')) {
        if (!quiet) onStatus('Enable "Allow access to file URLs" in chrome://extensions → ApplyPilot → Details.');
        return;
      }
      if (tab.url && !/^https?:\/\//i.test(tab.url)) {
        if (!quiet) onStatus(`Switch to a job application page (${sanitizeLocation(tab.url)} cannot be scanned).`);
        return;
      }
      if(activeTabId&&activeTabId!==tab.id)endSession();activeTabId = tab.id;
      savedState=await load();answers=await approvedAnswers();
      let response: { ok?: boolean; result?: FormScanResult } | undefined;
      try {
        const frames=await chrome.scripting.executeScript({target:{tabId:tab.id,allFrames:true},func:()=>true});
        const scans=await Promise.all(frames.map(async frame=>{try{return {frameId:frame.frameId,response:await chrome.tabs.sendMessage(tab.id!,{type:'applypilot:scan',panelOpen:true},{frameId:frame.frameId})};}catch{await chrome.scripting.executeScript({target:{tabId:tab.id!,frameIds:[frame.frameId]},files:['content.js']});return {frameId:frame.frameId,response:await chrome.tabs.sendMessage(tab.id!,{type:'applypilot:scan',panelOpen:true},{frameId:frame.frameId})};}}));
        const best=scans.filter(s=>s.response?.ok&&s.response.result).sort((a,b)=>Number(b.response.result.summary.isApplicationForm)-Number(a.response.result.summary.isApplicationForm)||b.response.result.summary.active-a.response.result.summary.active)[0];
        response=best?.response;activeFrameId=best?.frameId??0;
      }catch(e){if(!quiet)onStatus('Cannot access this page. Check extension site access and reload.');return;}
      if (!response?.ok || !response.result) {
        if (!quiet) onStatus('Could not scan this page. Refresh it and try again.');
        return;
      }
      latestScan = response.result;
      rebuildPlan(true);
      render();
    } catch (e) {
      if (!quiet) onStatus(e instanceof Error ? e.message : String(e));
    }
  }

  async function runAutofill(automatic=false) {
    if (!activeTabId||filling||(automatic&&!continuous)) return;
    savedState=await load();answers=await approvedAnswers();rebuildPlan(true);
    if(automatic&&(!continuous||latestScan?.url!==applicationUrl))return;
    const selected = plan.filter(p => p.status === 'ready' && p.selected && !drafts.has(p.key) && (!automatic||!attempted.has(p.key+':'+p.value)));
    if (!selected.length) return;
    filling=true;for(const p of selected)attempted.add(p.key+':'+p.value);
    if (fillBtn) {
      fillBtn.disabled = true;
      fillBtn.textContent = 'Filling…';
    }
    try {
      const payload: FillPayloadItem[] = [];
      for (const item of selected) {
        if (item.isFile && item.fileDocId) {
          const original = await getOriginal(item.fileDocId);
          if (!original) {
            item.status = 'failed';
            item.note = 'Upload manually';
            item.selected = false;
            continue;
          }
          payload.push({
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
          payload.push({
            key: item.key,
            type: item.type,
            value: item.value,
            matchedOption: item.matchedOption
          });
        }
      }

      if(automatic&&!continuous)return;
      if (payload.length) {
        const res = (await chrome.tabs.sendMessage(activeTabId, {
          type: 'applypilot:fill',
          items: payload
        },{frameId:activeFrameId})) as { ok?: boolean; results?: FillResultItem[]; scan?: FormScanResult } | undefined;

        if (!res?.ok || !Array.isArray(res.results)) {
          throw Error('Could not fill this page. Refresh the tab and try again.');
        }

        for(const r of res.results){const sent=selected.find(p=>p.key===r.key);if(sent){outcomes.set(r.key,{value:sent.value,ok:r.ok,reason:r.reason});if(r.ok)drafts.delete(r.key);}}
        const outcome = new Map(res.results.map(r => [r.key, r]));
        let count = 0;
        for (const item of plan) {
          const r = outcome.get(item.key);
          if (!r) continue;
          if (r.ok) {
            item.status = 'filled';
            item.selected = false;
            count++;
          } else {
            item.status = 'failed';
            item.note = r.reason || 'Copy & paste';
            item.selected = false;
          }
        }
        lastFillCount = count;
        filledOnce = true;
        if (res.scan) latestScan = res.scan;
        onStatus(
          count > 0
            ? `Filled ${count} field${count === 1 ? '' : 's'}. Review everything before submitting.`
            : 'No fields could be filled automatically.'
        );
      }
      render();
    } catch (e) {
      onStatus(e instanceof Error ? e.message : String(e));
      render();
    }finally{filling=false;scheduleContinuous();}
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg?.type === 'applypilot:scan-update' && msg.result) {
      if (activeTabId && sender.tab?.id === activeTabId && (sender.frameId??0)===activeFrameId) {
        const incoming = msg.result as FormScanResult;
        if(applicationUrl&&incoming.url!==applicationUrl)endSession();
        if(isBusy())return;
        if (latestScan?.summary.isApplicationForm && !incoming.summary.isApplicationForm && (sender.frameId ?? 0) !== 0) {
          return;
        }
        latestScan = incoming;
        rebuildPlan(true);
        render();scheduleContinuous();
      }
    }
  });

  chrome.tabs.onUpdated.addListener((id,change)=>{if(id===activeTabId&&change.status==='loading'){endSession();render();}});
  chrome.tabs.onRemoved.addListener(id=>{if(id===activeTabId){endSession();latestScan=undefined;render();}});
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&(changes.candidate||changes.approvedAnswers))void Promise.all([load(),approvedAnswers()]).then(([s,a])=>{savedState=s;answers=a;if(isBusy())return;rebuildPlan(false);render();});});
  render();
  return {
    scan: scanActiveTab,
    refresh: () => {
      rebuildPlan(true);
      render();
    }
  };
}
