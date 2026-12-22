import {saveOriginal,getOriginal,deleteOriginal,clearOriginals,download} from './files';
import {editor} from './editor';
import {blankKnowledge,knowledgeSchema,mergeKnowledge} from './knowledge';
import {recognize} from './recognize';
import './style.css';
import {reportSchema,emptyState,projectPrompt,type Source} from './model';
import {extract} from './extract';
import {load,save,clear,storageBytes} from './storage';
import {mountScanner} from './scanner-ui';
const app=document.querySelector<HTMLElement>('#app')!;
app.innerHTML=`
<header class="app-header">
  <div class="brand">
    <span class="brand-mark" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5"/><path d="M12 12v9"/><path d="M12 12L4 7.5"/></svg>
    </span>
    <span class="brand-name">ApplyPilot</span>
  </div>
  <button id="open-full-view" class="btn-ghost btn-sm" type="button" title="Open in full tab">Full view ↗</button>
</header>
<p id="status" role="status"></p>
<nav class="tabs" aria-label="Workspace navigation">
  <button id="detect-step" type="button">This application</button>
  <button id="profile-step" type="button">Profile</button>
</nav>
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
    <span>Processed locally · No AI requests or website access. Local data is not encrypted.</span>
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
<section id="detect-section" class="card af-card" hidden>
  <div id="scanner-root"></div>
</section>
<details id="data-tools">
  <summary>Data & privacy</summary>
  <p id="storage-info" class="helper-text"></p>
  <div class="actions-row">
    <button id="export" class="btn-secondary btn-sm" type="button">Export profile JSON</button>
    <button id="delete" class="danger btn-sm" type="button">Delete all data</button>
  </div>
</details>`;
let state=await load();
if(!state.onboardingStarted&&(state.documents.length||state.knowledge?.name||state.knowledge?.email))state.onboardingStarted=true;
let pending:Source|undefined;let pendingFile:File|undefined;let processing=false;let saving=false;let readProfile:ReturnType<typeof editor>;
const $=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const value=(id:string)=>$<HTMLInputElement>(id).value;
const status=(s:string)=>{$('status').textContent=s;};
function action(id:string,fn:()=>Promise<void>|void){$(id).addEventListener('click',()=>{Promise.resolve().then(()=>{if(processing)throw Error('Wait for extraction to finish.');if(saving)throw Error('Wait for saving to finish.');return fn();}).catch(e=>status(e.message||String(e)));});}
function show(step:string){
 const inProfile=step!=='detect';
 for(const id of ['upload','profile','preferences','knowledge','detect']){
  $(id+'-section').hidden=id!==step;
 }
 const detectTab=$('detect-step'),profileTab=$('profile-step');
 if(step==='detect')detectTab.setAttribute('aria-current','page');else detectTab.removeAttribute('aria-current');
 if(inProfile)profileTab.setAttribute('aria-current','page');else profileTab.removeAttribute('aria-current');
 const subMap:Record<string,string>={profile:'profile-details-step',preferences:'preferences-step',upload:'upload-step',knowledge:'knowledge-step'};
 for(const [s,btnId] of Object.entries(subMap)){
  const b=$(btnId);
  if(s===step)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 }
 $('profile-subnav').hidden=!state.onboardingStarted||step==='detect';
 $('data-tools').hidden=!state.onboardingStarted||step==='detect';
 app.classList.toggle('is-onboarding',!state.onboardingStarted&&(step==='upload'||step==='profile'));
}
function render(draft=state.knowledge||blankKnowledge()){
 const form=$<HTMLFormElement>('profile');const quick=!!pending||!state.onboardingStarted;
 readProfile=editor(form,draft,quick);
 const heading=$('profile-section').querySelector('h2')!;const desc=$('profile-section').querySelector('p')!;
 heading.textContent=quick?'Quick profile review':'Your profile';
 desc.textContent=quick?'Check your contact details and finish. Extracted details stay unreviewed until you choose to review them.':'Scroll through your details below. Open any section to edit or review.';
 document.querySelector<HTMLElement>('.tabs')!.hidden=!state.onboardingStarted;
 const uploadHeading=$('upload-section').querySelector('h1')!;
 uploadHeading.textContent=state.onboardingStarted?'Resumes & sources':'Start with your resume';
 $('skip-resume').parentElement!.hidden=!!state.onboardingStarted;
 $('upload-section').classList.toggle('upload-card',true);
 const prefs=form.querySelector<HTMLDetailsElement>('[data-preferences]')!;prefs.open=true;
 $('preferences').replaceChildren(prefs);
 const prefActions=document.createElement('div');prefActions.className='actions-row actions-row-start';
 const savePrefs=document.createElement('button');savePrefs.textContent='Save preferences';prefActions.append(savePrefs);$('preferences').append(prefActions);
 const submitRow=document.createElement('div');submitRow.className='actions-row';
 const button=document.createElement('button');button.textContent=quick?'Finish onboarding':'Save profile';submitRow.append(button);form.append(submitRow);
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
async function persistProfile(advance:boolean){
 if(processing)throw Error('Wait for extraction to finish.');
 if(saving)throw Error('Wait for saving to finish.');
 saving=true;
 try{
  const knowledge=knowledgeSchema.parse(readProfile());
  for(const key of ['name','email','phone']){const e=knowledge.provenance[key];if(e?.origin==='resume-extracted')knowledge.provenance[key]={...e,origin:'user-reviewed'};}
  const confirmLinks=$('profile').querySelector<HTMLInputElement>('input[name="confirmLinks"]');
  if(confirmLinks?.checked){
   for(const [p,e] of Object.entries(knowledge.provenance)){
    if(p.startsWith('links.')&&e?.origin==='resume-extracted'){
     const idx=Number(p.slice(6));
     const link=knowledge.links[idx];
     if(link&&['LinkedIn','GitHub','Portfolio / other','Portfolio','Coding profile'].includes(link.type||'')){
      knowledge.provenance[p]={...e,origin:'user-reviewed'};
     }
    }
   }
  }
  const next={...state,knowledge,onboardingStarted:true,profile:{...state.profile,name:knowledge.name,email:knowledge.email,phone:knowledge.phone},documents:pending?[...state.documents,pending]:state.documents};
  if(pending&&pendingFile)await saveOriginal(pending.id,pendingFile);
  try{await save(next);}catch(e){if(pending)await deleteOriginal(pending.id);throw e;}
  state=next;pending=undefined;pendingFile=undefined;$('review').replaceChildren();render();
  if(advance)show('profile');
  status('Profile saved locally. You can edit it at any time.');
 }finally{saving=false;}
}
$('profile').addEventListener('submit',e=>{e.preventDefault();void persistProfile(true).catch(e=>status(String(e)));});
$('preferences').addEventListener('submit',e=>{e.preventDefault();void persistProfile(false).then(()=>{show('knowledge');status('Preferences saved locally.');}).catch(e=>status(String(e)));});
for(const step of ['upload','profile','preferences','knowledge','detect'])action(step+'-step',()=>{if(processing)return;if(pending&&step!=='profile'&&step!=='upload'){show('profile');status('Approve and save the reviewed profile before continuing.');return;}show(step);if(step==='detect')void scanner.scan(true);});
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
  show('profile');status('Resume extracted. Review prefilled details and fill only what is missing.');
 }catch(e){status('Import failed: '+String(e));}
 finally{processing=false;input.disabled=false;input.value='';$('processing').hidden=true;}
}
$('document').addEventListener('change',()=>{const file=$<HTMLInputElement>('document').files?.[0];if(file)void importFile(file);});
action('prompt',()=>{$<HTMLTextAreaElement>('prompt-output').value=projectPrompt(value('repository'),value('context'));});
action('copy',async()=>{await navigator.clipboard.writeText(value('prompt-output'));status('Prompt copied.');});
action('approve-project',async()=>{const report=reportSchema.parse(JSON.parse(value('report')));const existing=state.projects.find(p=>p.report.repository===report.repository);const project={id:existing?.id||crypto.randomUUID(),report,origin:value('report-origin') as 'user-provided'|'ai-generated-and-user-approved',approvedAt:new Date().toISOString()};const currentDraft=readProfile();const next={...state,projects:[...state.projects.filter(p=>p.id!==project.id),project]};await save(next);state=next;render(currentDraft);status('Reviewed project saved.');});
action('export',async()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({...state,approvedAnswers:await (await import('./answers')).approvedAnswers()},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='applypilot-data.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
action('delete',async()=>{if(!confirm('Permanently delete all ApplyPilot data in this browser?'))return;await clearOriginals();await clear();state=emptyState();pending=undefined;pendingFile=undefined;$('review').replaceChildren();for(const id of ['report','context','repository','prompt-output'])$<HTMLInputElement>(id).value='';render();show('upload');status('All local candidate data deleted. Exported files are unaffected.');});
$<HTMLTextAreaElement>('report').value=JSON.stringify({title:'',repository:'https://github.com/',overview:'',functionality:[],technologies:[],architecture:'',implementation:'',decisions:[],challenges:[],security:'',performance:'',testing:'',limitations:[],personalContributions:[],sources:[{path:'README.md',claim:''}]},null,2);
const scanner=mountScanner($('scanner-root'),{
 getKnowledge:()=>readProfile?readProfile():(state.knowledge||blankKnowledge()),
 getLatestDocument:()=>state.documents.at(-1)
},status);
action('open-full-view',()=>{void chrome.runtime.openOptionsPage();});
render();
const initialDefault=state.onboardingStarted||state.documents.length||state.knowledge?.name||state.knowledge?.email?'profile':'upload';
show(initialDefault);
if(initialDefault==='profile'){
 void (async()=>{
  try{
   const session=await chrome.storage.session?.get('openToScannerTabId');
   if(session?.openToScannerTabId!==undefined){
    await chrome.storage.session.remove('openToScannerTabId');
    show('detect');
    await scanner.scan(true);
    return;
   }
   const [active]=await chrome.tabs.query({active:true,currentWindow:true});
   if(active?.id!==undefined&&active.url&&/^https?:\/\//i.test(active.url)){
    const reply=await chrome.runtime.sendMessage({type:'applypilot:has-form',tabId:active.id}) as {hasForm?:boolean}|undefined;
    if(reply?.hasForm){
     show('detect');
     await scanner.scan(true);
    }
   }
  }catch{
   // Stay on Profile if active tab check is unavailable.
  }
 })();
}
