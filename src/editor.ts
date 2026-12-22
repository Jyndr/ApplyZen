import {type Knowledge,entryFields,achievementTypes,type Section,type Entry} from './knowledge';
import {canonicalSkill,skillSuggestions,unique,roles,skillGroups} from './catalog';
import {safeLink} from './model';
let counter=0;
function field(parent:HTMLElement,label:string,value:string,change:(v:string)=>void,type='text',options:string[]=[]){const wrap=document.createElement('label');wrap.textContent=label;const input=document.createElement(type==='textarea'?'textarea':'input');input.value=value;input.setAttribute('aria-label',label);input.setAttribute('name',label==='Full name'?'name':label.toLowerCase());if(input instanceof HTMLInputElement)input.type=type==='textarea'?'text':type;input.addEventListener('input',()=>change(input.value));if(options.length){const list=document.createElement('datalist');list.id='choices-'+counter++;for(const v of options){const o=document.createElement('option');o.value=v;list.append(o);}input.setAttribute('list',list.id);wrap.append(list);}wrap.append(input);parent.append(wrap);return input;}
export function chips(parent:HTMLElement,label:string,values:string[],suggest:(q:string)=>string[],onChange:(v:string[])=>void,canonical=(s:string)=>s.trim()){
 const box=document.createElement('fieldset');box.className='chip-group';const legend=document.createElement('legend');legend.textContent=label;box.append(legend);const selected=document.createElement('div');selected.className='chip-list';box.append(selected);const input=field(box,'Search '+label,'',()=>{});input.placeholder='Type to search or press Enter to add custom…';const results=document.createElement('div');results.className='suggestions';box.append(results);
 function render(){selected.replaceChildren();for(const v of values){const b=document.createElement('button');b.type='button';b.className='chip';b.textContent=v+' ×';b.setAttribute('aria-label','Remove '+v);b.onclick=()=>{values=values.filter(x=>x!==v);onChange(values);render();};selected.append(b);}}
 function add(v:string){if(!v.trim())return;values=unique([...values,canonical(v)]);onChange(values);input.value='';results.replaceChildren();render();}
 input.oninput=()=>{results.replaceChildren();const q=input.value.trim();if(!q)return;for(const v of unique([...suggest(q).slice(0,12),q])){const b=document.createElement('button');b.type='button';b.textContent=v;b.onclick=()=>add(v);results.append(b);}};input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add(input.value);}};parent.append(box);render();
}
const titles:Record<string,string>={startYear:'Start year',graduationYear:'Graduation year',grade:'CGPA or equivalent',employmentType:'Employment type',startDate:'Start date',endDate:'End date',liveDemo:'Live demo',personalContributions:'Personal contributions',supportingLink:'Supporting link'};
const linkTypes=['GitHub','Repository','LinkedIn','Coding profile','Live demo','Certificate','Portfolio / other','Other'];
export function editor(parent:HTMLElement,knowledge:Knowledge,quick=false){
 const k=structuredClone(knowledge);
 function mark(path:string){const old=k.provenance[path];k.provenance[path]={...old,origin:old?.sourceId?'user-reviewed':'user-provided'};}
 function removeEvidence(section:string,index:number){const prefix=section+'.';const next={...k.provenance};for(const key of Object.keys(next))if(key.startsWith(prefix))delete next[key];for(const [key,e]of Object.entries(k.provenance)){if(!key.startsWith(prefix))continue;const n=Number(key.slice(prefix.length));if(n<index)next[key]=e;else if(n>index)next[prefix+(n-1)]=e;}k.provenance=next;}
 parent.replaceChildren();
 const basics=document.createElement(quick?'div':'details');
 if(quick){basics.className='quick-basics';}
 else{const title=document.createElement('summary');title.textContent='Personal information';basics.append(title);}
 const basicsBody=quick?basics:document.createElement('div');
 if(!quick){basicsBody.className='section-body field-grid';basics.append(basicsBody);}
 parent.append(basics);
 for(const [key,label,type]of [['name','Full name','text'],['email','Email','email'],['phone','Phone','tel']]as const)field(basicsBody,label,k[key],v=>{k[key]=v;mark(key);},type);
 if(!quick){
  field(basicsBody,'First name (optional override)',k.firstName||'',v=>{k.firstName=v;mark('name');},'text');
  field(basicsBody,'Last name (optional override)',k.lastName||'',v=>{k.lastName=v;mark('name');},'text');
 }
 function section(title:string){const d=document.createElement('details');const s=document.createElement('summary');s.textContent=title;const body=document.createElement('div');body.className='section-body';d.append(s,body);parent.append(d);return {details:d,body};}
 const loc=section('Location (optional)');
 const locGrid=document.createElement('div');locGrid.className='field-grid';loc.body.append(locGrid);
 const locationInputs:Record<string,HTMLInputElement|HTMLTextAreaElement>={};
 for(const key of ['country','state','city','postalCode','street']as const)locationInputs[key]=field(locGrid,key==='postalCode'?'Postal code':key[0].toUpperCase()+key.slice(1),k.location[key],v=>{k.location[key]=v;mark('location');});
 let geoPromise:Promise<{country:string;state:string;city:string}[]>|undefined;
 for(const key of ['country','state','city']as const){const input=locationInputs[key];const suggestions=document.createElement('div');suggestions.className='suggestions';input.parentElement!.append(suggestions);let generation=0;input.addEventListener('input',async()=>{const id=++generation;const q=input.value.toLowerCase();suggestions.replaceChildren();if(q.length<2)return;try{geoPromise??=fetch(chrome.runtime.getURL('locations.json')).then(r=>{if(!r.ok)throw Error('Location catalog unavailable');return r.json();});const data=await geoPromise;if(id!==generation)return;const matches=data.filter(v=>v[key].toLowerCase().startsWith(q)&& (key==='country'||!k.location.country||v.country.toLowerCase()===k.location.country.toLowerCase())&&(key!=='city'||!k.location.state||v.state.toLowerCase()===k.location.state.toLowerCase()));const seen=new Set<string>();for(const row of matches){const label=key==='city'?`${row.city}, ${row.state}, ${row.country}`:key==='state'?`${row.state}, ${row.country}`:row.country;if(seen.has(label))continue;seen.add(label);const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{if(k.location.country!==row.country){k.location.state='';k.location.city='';}if(key==='state'&&k.location.state!==row.state)k.location.city='';k.location.country=row.country;if(key!=='country')k.location.state=row.state;if(key==='city')k.location.city=row.city;for(const part of ['country','state','city'])locationInputs[part].value=k.location[part as keyof typeof k.location];mark('location');suggestions.replaceChildren();};suggestions.append(b);if(seen.size===12)break;}}catch{suggestions.textContent='Suggestions unavailable. Manual entry is still available.';}});}
 const skillSection=section('Skills (optional)');
 const categories=document.createElement('p');categories.className='helper-text';categories.textContent=Object.keys(skillGroups).join(' · ');skillSection.body.append(categories);
 chips(skillSection.body,'Skills',k.skills,skillSuggestions,v=>{const previous=k.skills;k.skills=v;const evidence=Object.fromEntries(previous.map((s,i)=>[s,k.provenance[`skills.${i}`]]));for(const path of Object.keys(k.provenance))if(path.startsWith('skills.'))delete k.provenance[path];v.forEach((s,i)=>k.provenance[`skills.${i}`]=evidence[s]||{origin:'user-provided'});},canonicalSkill);
 const linkDatalistId='saved-links-options';
 const linkDatalist=document.createElement('datalist');linkDatalist.id=linkDatalistId;
 function syncLinkDatalist(){linkDatalist.replaceChildren();for(const l of k.links){if(!l.url)continue;const o=document.createElement('option');o.value=l.url;o.label=l.type||'Link';linkDatalist.append(o);}}
 function unassignedLinks(){const used=new Set<string>();for(const p of k.projects){if(p.repository)used.add(p.repository.toLowerCase());if(p.liveDemo)used.add(p.liveDemo.toLowerCase());}for(const a of k.achievements){if(a.supportingLink)used.add(a.supportingLink.toLowerCase());}return k.links.filter(l=>l.url&&!used.has(l.url.toLowerCase()));}
 parent.append(linkDatalist);
 const links=section('Professional profiles (optional)');
 const linkStatus=document.createElement('p');linkStatus.className='helper-text';links.body.append(linkStatus);
 const linkList=document.createElement('div');linkList.className='link-list';links.body.append(linkList);
 function updateLinkStatus(){syncLinkDatalist();const free=unassignedLinks();linkStatus.textContent=free.length?`${free.length} unassigned link${free.length===1?'':'s'} — select them directly inside Projects or Achievements, or keep them here.`:'All links are assigned or ready to use.';}
 function renderLinks(){linkList.replaceChildren();k.links.forEach((row,i)=>{const box=document.createElement('div');box.className='link-row';field(box,'Profile type',row.type||'',v=>row.type=v,'text',linkTypes);const urlInput=field(box,'Profile URL',row.url||'',v=>{row.url=v;mark(`links.${i}`);updateLinkStatus();const safe=safeLink(v);if(openLink){if(safe){openLink.href=safe;openLink.hidden=false;}else openLink.hidden=true;}},'url');urlInput.placeholder='https://…';const actions=document.createElement('div');actions.className='link-row-actions';const openLink=document.createElement('a');openLink.className='link-open';openLink.target='_blank';openLink.rel='noopener noreferrer';openLink.textContent='↗';openLink.setAttribute('aria-label','Open link');openLink.title='Open in new tab';const initialSafe=safeLink(row.url||'');if(initialSafe)openLink.href=initialSafe;else openLink.hidden=true;const remove=document.createElement('button');remove.type='button';remove.className='btn-ghost btn-sm';remove.textContent='×';remove.setAttribute('aria-label','Remove link');remove.title='Remove link';remove.onclick=()=>{removeEvidence('links',i);k.links.splice(i,1);renderLinks();};actions.append(openLink,remove);box.append(actions);linkList.append(box);});updateLinkStatus();}
 const addLink=document.createElement('button');addLink.type='button';addLink.className='btn-secondary btn-sm';addLink.textContent='Add professional link';addLink.onclick=()=>{k.links.push({type:'',url:''});renderLinks();};links.body.append(addLink);renderLinks();
 const sectionRenderers={} as Record<Section,()=>void>;
 function convertEntry(from:Section,row:Entry,to:Section):Entry{
  const primary=row.title||row.name||row.role||row.institution||row.company||'';
  const body=row.description||row.responsibilities||row.notes||'';
  const link=row.supportingLink||row.repository||row.liveDemo||'';
  const preserved=[row.notes,body].filter(Boolean).join('\n');
  if(to==='achievements')return {type:'Other',title:primary,description:body,supportingLink:link,notes:preserved};
  if(to==='projects')return {name:primary,description:body,technologies:row.technologies||'',repository:/github\.com/i.test(link)?link:'',liveDemo:link&&!/github\.com/i.test(link)?link:'',personalContributions:'',notes:preserved};
  if(to==='experience')return {company:row.company||'',role:primary,employmentType:row.employmentType||'',startDate:row.startDate||'',endDate:row.endDate||'',responsibilities:body||primary,notes:preserved};
  return {institution:primary,degree:row.degree||'',specialization:row.specialization||'',startYear:row.startYear||'',graduationYear:row.graduationYear||'',grade:row.grade||'',notes:preserved||primary};
 }
 for(const key of Object.keys(entryFields) as Section[]){const group=section(key[0].toUpperCase()+key.slice(1)+' (optional)');const rows=document.createElement('div');group.body.append(rows);function renderRows(){rows.replaceChildren();k[key].forEach((row,i)=>{const card=document.createElement('div');card.className='entry-card';const head=document.createElement('div');head.className='entry-card-head';const title=document.createElement('span');title.className='entry-card-title';title.textContent=`${key} ${i+1}`;const controls=document.createElement('div');controls.className='entry-card-controls';const move=document.createElement('select');move.className='entry-move';move.setAttribute('aria-label',`Move ${key} ${i+1} to section`);const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Move to…';move.append(placeholder);for(const target of Object.keys(entryFields) as Section[]){if(target===key)continue;const o=document.createElement('option');o.value=target;o.textContent=target[0].toUpperCase()+target.slice(1);move.append(o);}move.onchange=()=>{const target=move.value as Section;if(!target)return;const oldEvidence=k.provenance[`${key}.${i}`];const moved=convertEntry(key,row,target);removeEvidence(key,i);k[key].splice(i,1);k[target].push(moved);if(oldEvidence)k.provenance[`${target}.${k[target].length-1}`]={...oldEvidence,origin:oldEvidence.sourceId?'resume-extracted':'user-provided'};renderRows();sectionRenderers[target]?.();updateLinkStatus();};const remove=document.createElement('button');remove.type='button';remove.className='btn-ghost btn-sm';remove.textContent='Remove '+key+' entry';remove.onclick=()=>{removeEvidence(key,i);k[key].splice(i,1);renderRows();updateLinkStatus();};controls.append(move,remove);head.append(title,controls);card.append(head);const grid=document.createElement('div');grid.className='field-grid';for(const f of entryFields[key]){const labelText=f==='name'?'Project name':titles[f]||f[0].toUpperCase()+f.slice(1);if(key==='achievements'&&f==='type'){const wrap=document.createElement('label');wrap.textContent=labelText;const sel=document.createElement('select');sel.setAttribute('aria-label',labelText);const current=row[f]||'Other';const opts=[...new Set([...achievementTypes,current])];for(const opt of opts){const o=document.createElement('option');o.value=opt;o.textContent=opt;sel.append(o);}sel.value=current;sel.onchange=()=>{row[f]=sel.value;mark(`${key}.${i}`);};wrap.append(sel);grid.append(wrap);continue;}const isWide=/description|responsibilities|Contributions/.test(f);const isLink=/repository|liveDemo|supportingLink/.test(f);const el=field(grid,labelText,row[f]||'',v=>{row[f]=v;mark(`${key}.${i}`);if(isLink)updateLinkStatus();},isWide?'textarea':/Date$/.test(f)?'date':isLink?'url':'text');if(isLink){el.setAttribute('list',linkDatalistId);el.placeholder='Leave blank or pick a saved link…';}if(isWide)el.parentElement!.classList.add('field-span-full');}if(row.notes){const notesEl=field(grid,'Source notes',row.notes,v=>row.notes=v,'textarea');notesEl.parentElement!.classList.add('field-span-full');}card.append(grid);rows.append(card);});}sectionRenderers[key]=renderRows;const add=document.createElement('button');add.type='button';add.className='btn-secondary btn-sm';add.textContent='Add '+key;add.onclick=()=>{k[key].push({});renderRows();};group.body.append(add);renderRows();}
 const prefs=section('Job preferences (optional)');prefs.details.dataset.preferences='true';prefs.details.classList.add('prefs-details');
 for(const [key,label,options]of [['roles','Preferred roles',roles],['employment','Employment types',['Internship','Full-time','Part-time','Contract','Flexible','Not decided']],['workMode','Work modes',['Remote','Hybrid','On-site','Flexible','Not decided']],['locations','Preferred locations',[]],['industries','Preferred industries',['Technology','Finance','Healthcare','Education','Manufacturing','Flexible']]]as [string,string,string[]][]){chips(prefs.body,label,(k.preferences[key] as string[])||[],q=>options.filter(v=>v.toLowerCase().includes(q.toLowerCase())),v=>{k.preferences[key]=v;mark('preferences');});}
 const prefGrid=document.createElement('div');prefGrid.className='field-grid';prefs.body.append(prefGrid);
 const prefFields:Record<string,string[]>={relocation:['Yes','No','Flexible','Not decided','Not applicable'],noticePeriod:['Immediate','15 days','30 days','60 days','90 days','Negotiable','Not applicable'],internshipDuration:['3 months','6 months','12 months','Flexible','Not applicable'],workingHours:['20 hours/week','40 hours/week','Flexible','Not decided'],compensation:['Negotiable','Not decided','Not applicable'],currency:['INR','USD','EUR','GBP','CAD','AUD'],paymentPeriod:['Hour','Month','Year','Negotiable'],workAuthorization:['Authorized','Sponsorship required','Not decided','Not applicable'],answerLength:['Short','Medium','Detailed','Flexible'],writingTone:['Professional','Concise','Friendly','Technical','Flexible']};
 for(const [key,options]of Object.entries(prefFields))field(prefGrid,key.replace(/[A-Z]/g,c=>' '+c.toLowerCase()),String(k.preferences[key]||''),v=>{k.preferences[key]=v;mark('preferences');},'text',options);
 field(prefGrid,'Earliest available start date',String(k.preferences.startDate||''),v=>k.preferences.startDate=v,'date');
 if(Object.keys(k.legacy).length){const old=section('Previous profile notes (preserved)');const oldGrid=document.createElement('div');oldGrid.className='field-stack';old.body.append(oldGrid);for(const [key,v]of Object.entries(k.legacy))field(oldGrid,key,v,value=>k.legacy[key]=value,'textarea');}
 if(quick){
  const items:[string,number][]=[['skills',k.skills.length],['education entries',k.education.length],['roles',k.experience.length],['projects',k.projects.length],['achievements',k.achievements.length],['links',k.links.length]];
  if(items.some(([,count])=>count>0)){const summary=document.createElement('div');summary.className='extraction-summary';for(const [label,count]of items){const pill=document.createElement('span');pill.className='summary-pill';pill.textContent=`${count} ${label}`;summary.append(pill);}basics.before(summary);}
  const primaryLinks=k.links.filter(l=>l.url&&['LinkedIn','GitHub','Portfolio / other','Portfolio','Coding profile'].includes(l.type||''));
  if(primaryLinks.length){
   const linkPreview=document.createElement('div');linkPreview.className='quick-links-confirm';
   const confirmToggle=document.createElement('label');confirmToggle.className='af-continuous-toggle';
   const cb=document.createElement('input');cb.type='checkbox';cb.checked=true;cb.name='confirmLinks';
   cb.setAttribute('aria-label','Confirm extracted profile links');
   confirmToggle.append(cb,` Confirm extracted links (${primaryLinks.map(l=>`${l.type}: ${l.url}`).join(' · ')})`);
   linkPreview.append(confirmToggle);basics.after(linkPreview);
  }
  for(const detail of parent.querySelectorAll<HTMLDetailsElement>(':scope > details')){detail.hidden=detail!==loc.details;}
  loc.details.hidden=!!k.location.city;
 } else {
  for(const detail of parent.querySelectorAll<HTMLDetailsElement>(':scope > details')){
   const title=detail.querySelector('summary')!;const label=title.textContent||'';const key=label.toLowerCase().split(' ')[0];
   const count=key==='professional'?k.links.length:Array.isArray(k[key as keyof Knowledge])?(k[key as keyof Knowledge] as unknown[]).length:null;
   const prefix=key==='professional'?'links':key;
   const unreviewed=Object.entries(k.provenance).filter(([path,e])=>path.startsWith(prefix+'.')&&e.origin==='resume-extracted').length;
   const cleanLabel=label.replace(' (optional)','');
   title.textContent=cleanLabel+(count!==null?` — ${count} ${unreviewed?'detected · review when ready':'entries'}`:'');
   if(detail.dataset.preferences)continue;
   const body=detail.querySelector<HTMLElement>('.section-body')!;
   const row=document.createElement('div');row.className='actions-row';
   const save=document.createElement('button');save.type='submit';save.className='btn-sm';save.textContent='Save '+cleanLabel.toLowerCase();
   save.onclick=()=>{for(const [path,e]of Object.entries(k.provenance))if((path===prefix||path.startsWith(prefix+'.'))&&e.origin==='resume-extracted')k.provenance[path]={...e,origin:'user-reviewed'};};
   row.append(save);body.append(row);
  }
 }
 return ()=>k;
}
