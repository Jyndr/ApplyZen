import {saveOriginal,getOriginal,deleteOriginal,clearOriginals,download} from './files';
import {editor} from './editor';
import {blankKnowledge,knowledgeSchema,mergeKnowledge} from './knowledge';
import {recognize} from './recognize';
import './style.css';
import {reportSchema,emptyState,projectPrompt,type Source} from './model';
import {extract} from './extract';
import {needsAiResumeInterpretation,mergeResumeSuggestions,requestResumeInterpretation} from './ai-resume';
import {aiStatus,aiModels,aiSave,aiChangeModel,aiUnlock,aiRemove,providerOrigin} from './ai/client';
import type {ProviderId,AiModel} from './ai/types';
import {load,save,clear,storageBytes} from './storage';
import {mountScanner} from './scanner-ui';
import type {ApplicationHistoryEntry} from './universal-schema';
import type {ApplicationSessionRecord} from './application-session';

const urlParams=new URLSearchParams(location.search);
const isExpandedView=urlParams.get('view')==='full';
const paramTabIdRaw=urlParams.get('tabId');
const paramTabId=paramTabIdRaw&&/^\d+$/.test(paramTabIdRaw)?Number(paramTabIdRaw):undefined;
const initialViewParam=urlParams.get('panel');

// Lucide-style consistent outline icons (24x24, stroke 2)
const ICON_USER=`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>`;
const ICON_MAXIMIZE=`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
const ICON_MINIMIZE=`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
const ICON_COLLAPSE=`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/><path d="m8 9 3 3-3 3"/></svg>`;

const app=document.querySelector<HTMLElement>('#app')!;
app.innerHTML=`
<header class="app-header compact-header">
  <div class="brand">
    <span class="brand-mark" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5"/><path d="M12 12v9"/><path d="M12 12L4 7.5"/></svg>
    </span>
    <span class="brand-name">ApplyPilot</span>
  </div>
  <div class="header-actions" role="toolbar" aria-label="ApplyPilot controls">
    <button id="open-profile-btn" class="icon-btn" type="button" title="Profile" aria-label="Profile">${ICON_USER}</button>
    <button id="collapse-panel-btn" class="icon-btn" type="button" title="Collapse side panel" aria-label="Collapse side panel">${ICON_COLLAPSE}</button>
  </div>
</header>
<nav id="workspace-nav" class="subtabs workspace-nav" aria-label="ApplyPilot sections">
  <button id="nav-assistant" type="button">Application Assistant</button>
  <button id="nav-profile" type="button">Candidate Profile</button>
  <button id="nav-resumes" type="button">Resumes</button>
  <button id="nav-settings" type="button"><svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><path d="m10 2 4 0 1 3 3 1 3 0 1 4-2 2 2 2-1 4-3 0-3 1-1 3h-4l-1-3-3-1H3l-1-4 2-2-2-2 1-4h3l3-1z"/><circle cx="12" cy="12" r="3.5"/></svg> Settings</button>
  <button id="nav-history" type="button">Application History</button>
</nav>
<div id="profile-back-bar" class="profile-back-bar" hidden>
  <button id="back-to-app-btn" class="btn-ghost btn-sm" type="button">← Back to application</button>
</div>
<p id="status" role="status"></p>
<nav id="profile-subnav" class="subtabs" aria-label="Profile sections" hidden>
  <button id="profile-details-step" type="button">Details</button>
  <button id="preferences-step" type="button">Preferences</button>
  <button id="upload-step" type="button">Resumes</button>
  <button id="knowledge-step" type="button">Knowledge</button>
</nav>
<section id="upload-section" class="card upload-card">
  <h1>Start with your resume</h1>
  <p class="upload-subtitle">Upload once. We’ll extract your details locally so you don’t have to type them.</p>
  <div class="dropzone" id="dropzone">
    <div class="dropzone-icon" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
    </div>
    <span class="dropzone-title">Drop your resume here or click to browse</span>
    <span class="dropzone-hint">Originals stay safely in this browser for future uploads</span>
    <div class="format-pills"><span>PDF</span><span>DOCX</span><span>TXT</span><span>≤ 10 MB</span></div>
    <input id="document" aria-label="Import document" type="file" accept=".pdf,.docx,.txt">
  </div>
  <div class="upload-skip">
    <button id="skip-resume" class="btn-ghost" type="button">Continue without resume</button>
  </div>
  <div id="processing" hidden>
    <h3>Reading your resume</h3>
    <progress aria-label="Processing resume"></progress>
    <p>Extracting text, links, and profile details locally…</p>
  </div>
  <p class="privacy-line">
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
    <span>Initial extraction is local. Candidate profile data is not encrypted; the optional saved AI key is encrypted separately.</span>
  </p>
  <div id="documents"></div>
</section>
<section id="profile-section" class="card" hidden>
  <div class="section-head">
    <h2>Quick profile review</h2>
    <p>Check your contact details and finish. Everything else can wait.</p>
  </div>
  <div id="review"></div>
  <form id="profile" class="profile-form"></form>
</section>
<section id="preferences-section" class="card" hidden>
  <div class="section-head">
    <h2>Job preferences</h2>
    <p>Optional — choose what matters to you or continue without preferences.</p>
  </div>
  <form id="preferences"></form>
  <div class="actions-row actions-row-start">
    <button id="skip-preferences" class="btn-ghost btn-sm" type="button">Continue to additional knowledge</button>
  </div>
</section>
<section id="knowledge-section" class="card" hidden>
  <div class="section-head">
    <h2>Additional knowledge</h2>
    <p>Notes and structured project reports reused across applications.</p>
  </div>
  <div class="field-stack">
    <div id="repository-suggestions"></div>
    <label>Previous application answers and additional notes<textarea id="additional-notes"></textarea></label>
    <div class="actions-row actions-row-start"><button id="save-notes" class="btn-secondary btn-sm" type="button">Save additional notes</button></div>
    <hr style="border:0;border-top:1px solid var(--border);margin:6px 0">
    <p class="helper-text">Explain your own work, or generate a prompt for an external chatbot. Copying it shares only the information you choose; review the chatbot’s privacy policy.</p>
    <label>Repository URL<input id="repository" type="url" placeholder="https://github.com/you/project"></label>
    <label>Candidate context<textarea id="context"></textarea></label>
    <div class="actions-row actions-row-start">
      <button id="prompt" class="btn-secondary btn-sm" type="button">Generate prompt</button>
      <button id="copy" class="btn-ghost btn-sm" type="button">Copy prompt</button>
    </div>
    <label>External analysis prompt<textarea id="prompt-output" readonly></textarea></label>
    <hr style="border:0;border-top:1px solid var(--border);margin:6px 0">
    <p class="helper-text">Paste a structured report, or edit the template for manual entry. Sources should identify files supporting each claim. Approval attests to your review, not independent verification.</p>
    <label>Project report JSON<textarea id="report" rows="12"></textarea></label>
    <label>Report origin<select id="report-origin"><option value="user-provided">Written by me</option><option value="ai-generated-and-user-approved">AI-generated, reviewed by me</option></select></label>
    <div class="actions-row actions-row-start"><button id="approve-project" type="button">Validate and approve project</button></div>
    <div id="projects"></div>
  </div>
</section>
<section id="detect-section" class="card af-card app-workspace" hidden>
  <button type="button" id="review-imports" hidden>Review imported profile details</button>
  <div id="scanner-root"></div>
</section>
<section id="settings-section" class="card" hidden>
  <h2>Settings</h2>
  <div class="settings-body">
    <label class="settings-toggle"><input id="setting-autofill" type="checkbox" checked><span>Auto-fill verified fields after activation</span></label>
    <p class="helper-text" style="margin:2px 0 10px">Existing values, passwords, legal consent checkboxes, and uncertain answers are never filled automatically.</p>
    <label class="settings-toggle"><input id="setting-devmode" type="checkbox"><span>Developer mode (show extraction diagnostics)</span></label>
    <label class="settings-toggle"><input id="setting-ai" type="checkbox"><span>Enable optional AI suggestions</span></label>
    <label class="settings-toggle"><input id="setting-page-ai" type="checkbox"><span>Automatically send unresolved questions on each application page to my selected provider</span></label>
    <p class="helper-text">Each batch can include question descriptions, options, job context, relevant verified facts and approved answers. Provider charges may apply. Review suggestions before filling. Resume interpretation requires a separate request.</p>
    <div id="ai-configuration" class="settings-memory">
      <h3>Provider connection</h3>
      <label>Keep key for<select id="ai-storage"><option value="session">This browser session</option><option value="encrypted">Future sessions, encrypted</option></select></label>
      <p class="helper-text">While unlocked, the key stays in memory available to trusted extension pages and the worker. Websites and content scripts cannot read it. Session keys expire when the browser closes and leave any encrypted key intact. Encrypted keys need your separate unlock secret once per browser session. A lost secret requires replacing the key.</p>
      <label>Provider<select id="ai-provider"><option value="">Select provider</option><option value="gemini">Google Gemini</option><option value="openai">OpenAI</option><option value="openrouter">OpenRouter</option></select></label>
      <label>Provider API key<input id="ai-api-key" type="password" autocomplete="off" spellcheck="false" placeholder="Enter or replace key"></label>
      <button id="ai-validate" type="button" class="btn-secondary btn-sm">Test connection & load models</button>
      <label>Model<select id="ai-model"><option value="">Validate a connection first</option></select></label>
      <label id="secret-field" hidden>Unlock secret (at least 12 characters)<input id="ai-unlock-secret" type="password" autocomplete="off" spellcheck="false"></label>
      <div class="actions-row"><button id="ai-save" type="button" class="btn-secondary btn-sm">Save or replace API key</button><button id="ai-unlock" type="button" class="btn-ghost btn-sm">Unlock saved key</button><button id="ai-remove" type="button" class="btn-ghost btn-sm">Remove API key</button></div>
      <p id="ai-connection-status" role="status" class="helper-text"></p>
    </div>
    <div id="advanced-memory-wrap" class="settings-memory">
      <p class="helper-text" style="margin:10px 0 6px"><strong>Saved answer memory</strong> — manage scoped answers saved across applications.</p>
      <div id="advanced-memory-list"></div>
    </div>
  </div>
</section>
<section id="history-section" class="card" hidden>
  <h2>Application History</h2>
  <p class="helper-text">Application steps and confirmed submissions are stored in this browser.</p>
  <div id="application-session-list"></div>
  <div id="advanced-history-list"></div>
</section>
<details id="data-tools">
  <summary>Data & privacy</summary>
  <p id="storage-info" class="helper-text"></p>
  <div class="actions-row">
    <button id="export" class="btn-secondary btn-sm" type="button">Export profile JSON</button>
    <button id="delete" class="danger btn-sm" type="button">Delete all data</button>
  </div>
</details>`;

if(isExpandedView)app.classList.add('is-expanded');

let state=await load();
if(!state.onboardingStarted&&(state.documents.length||state.knowledge?.name||state.knowledge?.email))state.onboardingStarted=true;
let pending:Source|undefined;let pendingFile:File|undefined;let processing=false;let saving=false;let readProfile:ReturnType<typeof editor>;
let currentStep='detect';
const $=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const value=(id:string)=>$<HTMLInputElement>(id).value;
const status=(s:string)=>{$('status').textContent=s;};
function action(id:string,fn:()=>Promise<void>|void){$(id).addEventListener('click',()=>{Promise.resolve().then(()=>{if(processing)throw Error('Wait for extraction to finish.');if(saving)throw Error('Wait for saving to finish.');return fn();}).catch(e=>status(e.message||String(e)));});}

function show(step:string){
 currentStep=step;
 const inProfile=step!=='detect';
 for(const id of ['upload','profile','preferences','knowledge','detect','settings','history']){
  $(id+'-section').hidden=id!==step;
 }
 const profileBtn=$('open-profile-btn');
 if(inProfile&&state.onboardingStarted)profileBtn.setAttribute('aria-pressed','true');
 else profileBtn.setAttribute('aria-pressed','false');
 const subMap:Record<string,string>={profile:'profile-details-step',preferences:'preferences-step',upload:'upload-step',knowledge:'knowledge-step'};
 for(const [s,btnId] of Object.entries(subMap)){
  const b=$(btnId);
  if(s===step)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 }
 $('profile-back-bar').hidden=!state.onboardingStarted||!inProfile;
 $('profile-subnav').hidden=!['profile','preferences','knowledge'].includes(step)||!state.onboardingStarted; $('upload-step').hidden=true;
 $('data-tools').hidden=!state.onboardingStarted||step!=='settings';
 for(const [nav,active] of Object.entries({'nav-assistant':step==='detect','nav-profile':['profile','preferences','knowledge'].includes(step),'nav-resumes':step==='upload','nav-settings':step==='settings','nav-history':step==='history'})){
  if(active)$(nav).setAttribute('aria-current','page');else $(nav).removeAttribute('aria-current');
 }
 app.classList.toggle('is-onboarding',!state.onboardingStarted&&(step==='upload'||step==='profile'));
}

function render(draft=state.knowledge||blankKnowledge()){
 const form=$<HTMLFormElement>('profile');const quick=!!pending||!state.onboardingStarted;
 form.oninput=form.onchange=form.onclick=null;
 readProfile=editor(form,draft,quick);
 const heading=$('profile-section').querySelector('h2')!;const desc=$('profile-section').querySelector('p')!;
 heading.textContent=quick?'Quick profile review':'Your profile';
 desc.textContent=quick?'Check your contact details and finish. Extracted details stay unreviewed until you choose to review them.':'Scroll through your details below. Open any section to edit or review.';
 const uploadHeading=$('upload-section').querySelector('h1')!;
 uploadHeading.textContent=state.onboardingStarted?'Resumes & sources':'Start with your resume';
 $('skip-resume').parentElement!.hidden=!!state.onboardingStarted;
 $('upload-section').classList.toggle('upload-card',true);
 const prefs=form.querySelector<HTMLDetailsElement>('[data-preferences]')!;prefs.open=true;
 $('preferences').replaceChildren(prefs);
 const prefActions=document.createElement('div');prefActions.className='actions-row actions-row-start';
 const savePrefs=document.createElement('button');savePrefs.textContent='Save preferences';prefActions.append(savePrefs);$('preferences').append(prefActions);
 const pendingPaths=()=>Object.entries(readProfile().provenance).filter(([,e])=>['resume-extracted','ai-generated'].includes(e.origin)).map(([path])=>path);
 $('review-imports').hidden=!pendingPaths().length;
 if(pendingPaths().length){
  const summary=document.createElement('section');summary.className='import-review';
  const prompt=document.createElement('p');prompt.textContent='Correct the profile below, then confirm the imported facts to use them for autofill. Saving alone keeps unchanged imports unverified.';
  const preview=()=>{
   const title=document.createElement('h3');title.textContent='Verify imported details';
   summary.replaceChildren(title,prompt);
   const displayed=new Map<string,string>();
   const valueAt=(path:string)=>path.split('.').reduce<any>((v,key)=>v?.[key],readProfile());
   const describe=(value:unknown):string=>typeof value==='object'&&value?Object.entries(value).filter(([,v])=>v).map(([k,v])=>(/^\d+$/.test(k)?'':k+' — ')+describe(v)).join(' · '):String(value);
   for(const path of pendingPaths()){
    const value=valueAt(path);
    if(!value||!describe(value))continue;
    displayed.set(path,JSON.stringify(value));
    const row=document.createElement('p');row.textContent=path.replace(/\.(\d+)/g,(_,n)=>' '+(Number(n)+1)).replaceAll('.',' · ')+' — '+describe(value);summary.append(row);
   }
   const confirmFacts=document.createElement('button');confirmFacts.type='button';confirmFacts.textContent='Confirm displayed facts and save';
   confirmFacts.onclick=()=>{
    if([...displayed].some(([path,value])=>JSON.stringify(valueAt(path))!==value)){preview();status('Details changed. Check the updated facts before confirming.');return;}
    void persistProfile(true,[...displayed.keys()]).catch(e=>status(String(e)));
   };
   summary.hidden=!displayed.size;
   if(displayed.size)summary.append(confirmFacts);
  };
  preview();form.prepend(summary);
  form.oninput=preview;
  form.onchange=preview;
  form.onclick=event=>{if(!summary.contains(event.target as Node))preview();};
 }
 const submitRow=document.createElement('div');submitRow.className='actions-row sticky-save-row';
 const button=document.createElement('button');button.id='save-profile-btn';button.className=quick?'btn-save-dirty':'btn-save-clean';button.textContent=pendingPaths().length?'Save without confirming imports':quick?'Save & finish':'Save profile';submitRow.append(button);form.append(submitRow);
 // Expand extracted profile sections so nothing is hidden behind nested accordions.
 if(!quick){for(const det of form.querySelectorAll<HTMLDetailsElement>(':scope > details'))det.open=true;}
 const markDirty=()=>{button.classList.remove('btn-save-clean');button.classList.add('btn-save-dirty');};
 form.addEventListener('input',markDirty);
 form.addEventListener('change',markDirty);
 $('documents').replaceChildren();
 for(const doc of state.documents){
  const details=document.createElement('details');details.className='doc-item';
  const summary=document.createElement('summary');summary.textContent=doc.name;
  const body=document.createElement('div');body.className='doc-item-body';
  const pre=document.createElement('pre');pre.textContent=doc.text+'\n\nLinks:\n'+doc.links.join('\n')+'\n\nWarnings:\n'+doc.warnings.join('\n');
  const row=document.createElement('div');row.className='actions-row actions-row-start';
  const original=document.createElement('button');original.type='button';original.className='btn-secondary btn-sm';original.textContent='Download original resume';
  original.onclick=async()=>{try{const file=await getOriginal(doc.id);if(!file){status('Original file unavailable for this older import. Import the same resume again to preserve it.');return;}download(file,doc.name);}catch(e){status(String(e));}};
  const del=document.createElement('button');del.type='button';del.className='danger btn-sm';del.textContent='Delete source';
  del.onclick=async()=>{try{if(Object.values(state.evidence).includes(doc.id)||Object.values(state.knowledge?.provenance||{}).some(e=>e.sourceId===doc.id)){status('Remove or edit profile facts referencing this source first.');return;}const currentDraft=readProfile();const next={...state,documents:state.documents.filter(d=>d.id!==doc.id)};await save(next);state=next;await deleteOriginal(doc.id);render(currentDraft);}catch(e){status(String(e));}};
  row.append(original,del);body.append(row,pre);details.append(summary,body);$('documents').append(details);
 }
 $('repository-suggestions').replaceChildren();
 const repositories=[...new Set([...draft.links.filter(l=>l.type==='Repository').map(l=>l.url),...draft.projects.map(p=>p.repository)].filter(Boolean))];
 for(const url of repositories){const b=document.createElement('button');b.type='button';b.className='btn-secondary btn-sm';b.textContent=url;b.onclick=()=>{$<HTMLInputElement>('repository').value=url;};$('repository-suggestions').append(b);}
 if(!value('repository')&&repositories.length)$<HTMLInputElement>('repository').value=repositories[0];
 $<HTMLTextAreaElement>('additional-notes').value=state.additionalNotes||'';
 $('projects').replaceChildren();
 for(const project of state.projects){
  const item=document.createElement('div');item.className='project-item';
  const title=document.createElement('p');title.textContent=project.report.title;
  const row=document.createElement('div');row.className='actions-row';row.style.marginTop='0';
  const edit=document.createElement('button');edit.type='button';edit.className='btn-secondary btn-sm';edit.textContent='Edit copy';edit.onclick=()=>{$<HTMLTextAreaElement>('report').value=JSON.stringify(project.report,null,2);};
  const del=document.createElement('button');del.type='button';del.className='danger btn-sm';del.textContent='Delete project';del.onclick=async()=>{try{const currentDraft=readProfile();const next={...state,projects:state.projects.filter(p=>p.id!==project.id)};await save(next);state=next;render(currentDraft);}catch(e){status(String(e));}};
  row.append(edit,del);item.append(title,row);$('projects').append(item);
 }
 void storageBytes().then(bytes=>{if(bytes!==null)$('storage-info').textContent=`Local storage used: ${(bytes/1024).toFixed(1)} KB`;});
}

async function persistProfile(advance:boolean,confirmed:string[]=[]){
 if(processing)throw Error('Wait for extraction to finish.');
 if(saving)throw Error('Wait for saving to finish.');
 saving=true;
 try{
  const knowledge=knowledgeSchema.parse(readProfile());
  for(const path of confirmed){
   const evidence=knowledge.provenance[path];
   if(evidence?.origin==='resume-extracted')evidence.origin='user-reviewed';
   else if(evidence?.origin==='ai-generated')evidence.origin='ai-generated-and-user-approved';
  }
  const next={...state,knowledge,onboardingStarted:true,profile:{...state.profile,name:knowledge.name,email:knowledge.email,phone:knowledge.phone},documents:pending?[...state.documents,pending]:state.documents};
  if(pending&&pendingFile)await saveOriginal(pending.id,pendingFile);
  try{await save(next);}catch(e){if(pending)await deleteOriginal(pending.id);throw e;}
  state=next;pending=undefined;pendingFile=undefined;$('review').replaceChildren();render();
  if(advance)show(confirmed.length&&scanner.isActive()?'detect':'profile');
  status('Profile saved locally. You can edit it at any time.');
 }finally{saving=false;}
}

$('profile').addEventListener('submit',e=>{e.preventDefault();void persistProfile(true).catch(e=>status(String(e)));});
$('preferences').addEventListener('submit',e=>{e.preventDefault();void persistProfile(false).then(()=>{show('knowledge');status('Preferences saved locally.');}).catch(e=>status(String(e)));});
for(const step of ['upload','preferences','knowledge'])action(step+'-step',()=>{if(processing)return;if(pending&&step!=='upload'){show('profile');status('Approve and save the reviewed profile before continuing.');return;}show(step);});
action('profile-details-step',()=>{if(processing)return;show('profile');});
action('skip-resume',()=>{if(!processing)show('profile');});
action('skip-preferences',()=>show('knowledge'));
action('save-notes',async()=>{const next={...state,additionalNotes:value('additional-notes')};await save(next);state=next;status('Additional notes saved locally.');});
const dropzone=$('dropzone');
for(const evt of ['dragenter','dragover'])dropzone.addEventListener(evt,e=>{e.preventDefault();dropzone.classList.add('is-dragging');});
for(const evt of ['dragleave','drop'])dropzone.addEventListener(evt,()=>{dropzone.classList.remove('is-dragging');});

async function importFile(file:File){
 const input=$<HTMLInputElement>('document');
 if(processing||saving){status('Wait for the current operation to finish before importing another resume.');input.value='';return;}
 if(pending){status('Save the current reviewed profile before importing another resume.');input.value='';show('profile');return;}
 processing=true;input.disabled=true;$('processing').hidden=false;status('Extracting locally…');
 try{
  const source=await extract(file);
  const existing=state.documents.find(d=>d.hash===source.hash);
  if(existing){await saveOriginal(existing.id,file);status('Duplicate document: original file preserved; saved profile unchanged.');show('profile');return;}
  const parsed=recognize(source.normalizedText||source.text,source.links,source.id);
  const merged=mergeKnowledge(readProfile(),parsed.knowledge);
  pending=source;pendingFile=file;render(merged.knowledge);$('review').replaceChildren();
  const warnings=document.createElement('p');warnings.className='review-warning';
  warnings.textContent=[...source.warnings,...parsed.warnings,'Conflicting saved values preserved: '+(merged.conflicts.join(', ')||'none')].join(' ');
  const debug=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Extracted text and source details';
  const original=document.createElement('pre');original.textContent=(source.originalText||source.text)+'\n\nEmbedded links:\n'+source.links.join('\n');
  const area=document.createElement('textarea');area.id='extracted';area.setAttribute('aria-label','Normalized extracted text');area.readOnly=true;area.value=source.normalizedText||source.text;
  debug.append(summary,warnings,original,area);$('review').append(debug);
  const aiEnabled=!!((await chrome.storage.local.get('applypilotSettings')).applypilotSettings as {aiEnabled?:boolean}|undefined)?.aiEnabled;
  if(aiEnabled&&needsAiResumeInterpretation(source,parsed.knowledge)){
   const help=document.createElement('p');help.className='helper-text';help.textContent='Optional: send this resume text to the configured AI provider to interpret unclear details. Returned facts stay unreviewed and cite exact resume excerpts.';
   const assist=document.createElement('button');assist.type='button';assist.className='btn-secondary btn-sm';assist.textContent='Ask AI to interpret this resume';
   assist.onclick=async()=>{
    assist.disabled=true;status('Interpreting resume with AI…');
    try{
     const {result,usage,cacheHit}=await requestResumeInterpretation(source);
     const metricKey=`resume:${source.hash}`;
     const all=(await chrome.storage.local.get('applypilotAiMetrics')).applypilotAiMetrics as Record<string,Record<string,number|string>>||{};
     const metric=all[metricKey]||{};
     const config=await aiStatus();if(config.configured){metric.provider=config.provider||'';metric.model=config.model||'';}
     if(cacheHit)metric.cacheHits=(Number(metric.cacheHits)||0)+1;
     else{metric.calls=(Number(metric.calls)||0)+1;metric.inputTokens=(Number(metric.inputTokens)||0)+usage.inputTokens;metric.outputTokens=(Number(metric.outputTokens)||0)+usage.outputTokens;metric.latencyMs=(Number(metric.latencyMs)||0)+usage.latencyMs;}
     all[metricKey]=metric;await chrome.storage.local.set({applypilotAiMetrics:all});
     if(pending?.id!==source.id){status('Resume context changed. AI suggestions were discarded.');return;}
     render(mergeResumeSuggestions(readProfile(),result,source));
     status(`AI suggested ${result.facts.length} unreviewed facts. Review each claim and source excerpt before use.${result.warnings.length?' '+result.warnings.join(' '):''}`);
    }catch(e){status(e instanceof Error?e.message:'AI resume interpretation is unavailable. Continue reviewing locally.');}
    finally{assist.disabled=false;}
   };
   $('review').append(help,assist);
  }
  show('profile');status('Resume extracted. Review prefilled details and fill only what is missing.');
 }catch(e){status('Import failed: '+String(e));}
 finally{processing=false;input.disabled=false;input.value='';$('processing').hidden=true;}
}

$('document').addEventListener('change',()=>{const file=$<HTMLInputElement>('document').files?.[0];if(file)void importFile(file);});
action('prompt',()=>{$<HTMLTextAreaElement>('prompt-output').value=projectPrompt(value('repository'),value('context'));});
action('copy',async()=>{await navigator.clipboard.writeText(value('prompt-output'));status('Prompt copied.');});
action('approve-project',async()=>{const report=reportSchema.parse(JSON.parse(value('report')));const existing=state.projects.find(p=>p.report.repository===report.repository);const project={id:existing?.id||crypto.randomUUID(),report,origin:value('report-origin') as 'user-provided'|'ai-generated-and-user-approved',approvedAt:new Date().toISOString()};const currentDraft=readProfile();const next={...state,projects:[...state.projects.filter(p=>p.id!==project.id),project]};await save(next);state=next;render(currentDraft);status('Reviewed project saved.');});
action('export', async () => {
 const approvedAnswers = await (await import('./answers')).approvedAnswers();
 const stored=await chrome.storage.local.get(['applypilotApplicationSessions','applypilotHistory']);
 const blob = new Blob([JSON.stringify({...state, approvedAnswers,applicationSessions:stored.applypilotApplicationSessions||[],applicationHistory:stored.applypilotHistory||[]}, null, 2)], {type: 'application/json'});
 download(blob, 'applypilot-data.json');
});
action('delete',async()=>{if(!confirm('Permanently delete all ApplyPilot data in this browser?'))return;await scanner.prepareForDataDeletion();await aiRemove().catch(()=>{});await clearOriginals();await clear();state=emptyState();pending=undefined;pendingFile=undefined;$('review').replaceChildren();for(const id of ['report','context','repository','prompt-output'])$<HTMLInputElement>(id).value='';render();show('upload');status('All local candidate data deleted. Exported files are unaffected.');});
$<HTMLTextAreaElement>('report').value=JSON.stringify({title:'',repository:'https://github.com/',overview:'',functionality:[],technologies:[],architecture:'',implementation:'',decisions:[],challenges:[],security:'',performance:'',testing:'',limitations:[],personalContributions:[],sources:[{path:'README.md',claim:''}]},null,2);

const shouldAutoActivate=state.onboardingStarted&&initialViewParam!=='profile';
const scanner=mountScanner($('scanner-root'),{
 getKnowledge:()=>readProfile?readProfile():(state.knowledge||blankKnowledge()),
 getLatestDocument:()=>state.documents.at(-1),
 targetTabId:paramTabId,
 autoActivate:shouldAutoActivate,
 isExpandedView
},status);

// Header icon controls: Profile & Collapse (maximize button removed per user request)
action('open-profile-btn',()=>{
 if(processing)return;
 if(currentStep==='detect')show('profile');
 else show('detect');
});
action('back-to-app-btn',()=>{
 if(processing)return;
 if(pending){show('profile');status('Save the reviewed profile before returning to the application.');return;}
 show('detect');
});
action('nav-assistant',()=>show('detect'));
action('review-imports',()=>{show('profile');document.querySelector('.import-review')?.scrollIntoView();});
action('nav-profile',()=>show('profile'));
action('nav-resumes',()=>show('upload'));
action('nav-settings',()=>show('settings'));
action('collapse-panel-btn',async()=>{
 await scanner.suspendForCollapse();
 try{
  window.close();
 }catch{
  status('Use the browser side panel close button to hide ApplyPilot.');
 }
});

async function initSettings(){
 const saved=(await chrome.storage.local.get('applypilotSettings')).applypilotSettings as {autoFillEnabled?:boolean;developerMode?:boolean;aiEnabled?:boolean;pageAiConsent?:boolean;theme?:'light'|'dark'|'system'}|undefined;
 const autoBox=$<HTMLInputElement>('setting-autofill');
 const devBox=$<HTMLInputElement>('setting-devmode');
 const aiBox=$<HTMLInputElement>('setting-ai');
 autoBox.checked=saved?.autoFillEnabled??true;
 devBox.checked=saved?.developerMode??false;
 aiBox.checked=saved?.aiEnabled??false;
 const consent=$<HTMLInputElement>('setting-page-ai');
 consent.checked=saved?.pageAiConsent===true;
 consent.disabled=!aiBox.checked;
 const persist=async()=>{
  await chrome.storage.local.set({applypilotSettings:{...saved,autoFillEnabled:autoBox.checked,developerMode:devBox.checked,aiEnabled:aiBox.checked,pageAiConsent:consent.checked}});
 };
 autoBox.onchange=()=>void persist();
 devBox.onchange=()=>void persist();
 consent.onchange=()=>void persist();
 aiBox.onchange=()=>{consent.disabled=!aiBox.checked;if(!aiBox.checked)consent.checked=false;void persist();};
 const mode=$<HTMLSelectElement>('ai-storage');
 let canUnlock=false;
 mode.onchange=()=>{
  $('secret-field').hidden=mode.value==='session';
  $('ai-unlock').hidden=mode.value==='session'||!canUnlock;
 };
 const provider=$<HTMLSelectElement>('ai-provider'),key=$<HTMLInputElement>('ai-api-key'),model=$<HTMLSelectElement>('ai-model'),secret=$<HTMLInputElement>('ai-unlock-secret'),connection=$('ai-connection-status');
 let models:AiModel[]=[];
 const setModels=(items:AiModel[],selected='')=>{models=items;model.replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=items.length?'Select a model':'No compatible models loaded';model.append(placeholder);for(const entry of items){const option=document.createElement('option');option.value=entry.id;option.textContent=entry.name===entry.id?entry.id:`${entry.name} (${entry.id})`;model.append(option);}model.value=items.some(m=>m.id===selected)?selected:'';};
 const refreshStatus=async()=>{const current=await aiStatus();mode.value=current.hasVault&&!current.sessionOnly?'encrypted':'session';
 $('secret-field').hidden=mode.value==='session';
 canUnlock=!current.unlocked&&!!current.hasVault;
 $('ai-unlock').hidden=!canUnlock;
 $('ai-remove').hidden=!current.configured;
 if(current.configured){
 if(!models.some(m=>m.id===current.model)&&current.model)setModels([{id:current.model,name:current.model}],current.model);
 provider.value=current.provider||'';connection.textContent=`Saved: ${current.provider} · ${current.model} · ${current.unlocked?'unlocked':'locked'}. ${current.sessionOnly?'Session only.':current.unlocked?'Encrypted key available this session.':'Enter your unlock secret to use AI.'}`;}else connection.textContent='No provider configured. Deterministic assistance remains available.';return current;};
 const selectedProvider=()=>{if(!['gemini','openai','openrouter'].includes(provider.value))throw Error('Select a provider first.');return provider.value as ProviderId;};
 $('ai-validate').onclick=async()=>{const button=$<HTMLButtonElement>('ai-validate');button.disabled=true;connection.textContent='Checking provider connection…';try{const choice=selectedProvider();const granted=await chrome.permissions.request({origins:[providerOrigin(choice)]});if(!granted)throw Error('Provider network access was not granted.');const found=await aiModels(choice,key.value.trim()||undefined);setModels(found);connection.textContent=found.length?`Connection accepted. Choose one of ${found.length} models; saving runs a small structured-output test.`:'Connection accepted, but no compatible models were listed.';}catch(e){connection.textContent=e instanceof Error?e.message:'Connection failed.';}finally{button.disabled=false;}};
 $('ai-save').onclick=async()=>{const button=$<HTMLButtonElement>('ai-save');button.disabled=true;connection.textContent='Saving AI configuration…';try{const selected=model.value;if(!selected||!models.some(m=>m.id===selected))throw Error('Choose a listed model first.');if(key.value.trim()){await aiSave(selectedProvider(),selected,key.value.trim(),secret.value,mode.value==='session');key.value='';secret.value='';}else{const current=await aiStatus();if(!current.configured||!current.unlocked||current.provider!==selectedProvider())throw Error('Enter a key to replace the provider or unlock the saved key to change models.');if(!!current.sessionOnly!==(mode.value==='session'))throw Error('Enter a key to change how it is stored.');await aiChangeModel(selected);}await refreshStatus();}catch(e){connection.textContent=e instanceof Error?e.message:'Could not save AI configuration.';}finally{button.disabled=false;}};
 $('ai-unlock').onclick=async()=>{try{await aiUnlock(secret.value);secret.value='';const current=await refreshStatus();if(current.provider){const found=await aiModels(current.provider);setModels(found,current.model);}}catch(e){connection.textContent=e instanceof Error?e.message:'Could not unlock AI settings.';}};
 $('ai-remove').onclick=async()=>{if(!confirm('Remove the saved AI provider and encrypted API key from this browser?'))return;try{await aiRemove();key.value='';secret.value='';provider.value='';setModels([]);aiBox.checked=false;consent.checked=false;consent.disabled=true;await persist();await refreshStatus();}catch(e){connection.textContent=e instanceof Error?e.message:'Could not remove AI credentials.';}};
 provider.onchange=()=>{key.value='';secret.value='';$('ai-unlock').hidden=true;setModels([]);connection.textContent='Enter the key for the selected provider, then validate the connection.';};
 chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='session'&&changes.applypilotAiSession&&!key.value&&!secret.value)void refreshStatus();
 });
 void refreshStatus();
 const list=$('advanced-memory-list');
 const histList=$('advanced-history-list');
 const renderMem=async()=>{
  const all=(await (await import('./answers')).approvedAnswers());
  const entries=Object.entries(all);
  list.replaceChildren();
  if(!entries.length){const p=document.createElement('p');p.className='helper-text';p.textContent='No saved custom answers yet.';list.append(p);}
  else{
   for(const [key,ans] of entries){
    const row=document.createElement('div');row.className='memory-row';
    const info=document.createElement('div');
    const q=document.createElement('strong');q.textContent=ans.question;
    const meta=document.createElement('span');meta.className='helper-text';
    const scope=ans.memory?.reuseScope||'application';
    meta.textContent=`${ans.value.slice(0,80)}${ans.value.length>80?'…':''} · ${scope}${ans.memory?.expiresAt?' · review '+ans.memory.expiresAt.slice(0,10):''}`;
    info.append(q,meta);
    const rm=document.createElement('button');rm.type='button';rm.className='btn-ghost btn-sm';rm.textContent='Remove';
    rm.onclick=async()=>{const next={...all};delete next[key];await chrome.storage.local.set({approvedAnswers:next});void renderMem();};
    row.append(info,rm);list.append(row);
   }
  }
  const hist=((await chrome.storage.local.get('applypilotHistory')).applypilotHistory as ApplicationHistoryEntry[]|undefined)||[];
  const sessions=((await chrome.storage.local.get('applypilotApplicationSessions')).applypilotApplicationSessions as ApplicationSessionRecord[]|undefined)||[];
  const sessionList=$('application-session-list');sessionList.replaceChildren();
  if(!sessions.length){const empty=document.createElement('p');empty.className='helper-text';empty.textContent='No application sessions yet.';sessionList.append(empty);}
  for(const session of sessions.slice(0,25)){
    const item=document.createElement('details');item.className='settings-memory';
    const summary=document.createElement('summary');summary.textContent=`${session.role||session.title||'Application'}${session.company?' · '+session.company:''} · ${session.pages.length} page${session.pages.length===1?'':'s'} · ${session.submissionState}`;item.append(summary);
    for(const page of session.pages){
      const heading=document.createElement('h3');heading.textContent=`Page ${session.pages.indexOf(page)+1} · ${page.questions.length} questions · ${page.aiAttempts} AI attempt${page.aiAttempts===1?'':'s'}`;item.append(heading);
      for(const question of page.questions){const row=document.createElement('p');row.className='helper-text';row.textContent=`${question.text} · ${question.status}${question.fillAccepted?' · filled':question.validationFailure?' · '+question.validationFailure:''}`;item.append(row);}
    }
    sessionList.append(item);
  }
  histList.replaceChildren();
  if(!hist.length){const p=document.createElement('p');p.className='helper-text';p.textContent='No verified submitted applications yet.';histList.append(p);}
  else{
   for(const h of hist.slice(0,25)){
    const row=document.createElement('div');row.className='memory-row';
    const info=document.createElement('div');
    const t=document.createElement('strong');t.textContent=h.title+(h.company?' · '+h.company:'');
    const m=document.createElement('span');m.className='helper-text';
    m.textContent=`${new Date(h.submittedAt).toLocaleDateString()}${h.referenceNumber?' · Ref '+h.referenceNumber:''}`;
    info.append(t,m);row.append(info);histList.append(row);
   }
  }
 };
 action('nav-history',()=>{show('history');void renderMem();});
 action('nav-settings',()=>void renderMem());
}
void initSettings();

render();
const initialDefault=!state.onboardingStarted?'upload':initialViewParam==='profile'?'profile':'detect';
show(initialDefault);
