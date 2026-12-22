import {test,expect,chromium} from '@playwright/test';
import path from 'node:path';
test('installed extension: review, persistence, duplicate detection, malformed import, deletion',async()=>{
 const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 try{let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker');const id=new URL(worker.url()).host;const page=await context.newPage();await page.goto(`chrome-extension://${id}/index.html`);
 await page.getByText('Continue without resume',{exact:true}).click();await page.locator('[name=name]').fill('Test Candidate');await page.getByRole('button',{name:/^(Finish onboarding|Save profile)$/}).click();await expect(page.getByRole('status')).toContainText('saved locally');await page.reload();await expect(page.locator('[name=name]')).toHaveValue('Test Candidate');
 const file={name:'resume.txt',mimeType:'text/plain',buffer:Buffer.from('Candidate email: test@example.com\nVerified education and project information. '.repeat(3))};
 if(await page.getByRole('button',{name:'Resumes',exact:true}).isVisible())await page.getByRole('button',{name:'Resumes',exact:true}).click();await page.getByLabel('Import document').setInputFiles(file);await page.getByText('Finish onboarding',{exact:true}).click();await expect(page.getByRole('status')).toContainText('saved locally');await expect(page.locator('[name=email]')).toHaveValue('test@example.com');if(await page.getByRole('button',{name:'Resumes',exact:true}).isVisible())await page.getByRole('button',{name:'Resumes',exact:true}).click();await page.getByLabel('Import document').setInputFiles(file);await expect(page.getByRole('status')).toContainText('Duplicate');
 await page.getByRole('button',{name:'Knowledge',exact:true}).click();await page.getByLabel('Project report JSON').fill('{}');await page.getByText('Validate and approve project',{exact:true}).click();await expect(page.getByRole('status')).toContainText('Invalid');
 await page.getByText('Data & privacy',{exact:true}).click();page.on('dialog',d=>d.accept());await page.getByText('Delete all data',{exact:true}).click();await expect(page.locator('[name=name]')).toHaveValue('');await page.reload();await expect(page.locator('[name=email]')).toHaveValue('');
 }finally{await context.close();}
});

test('PDF and DOCX extraction, links, scanned and corrupt inputs',async()=>{
 const {PDFDocument,StandardFonts}=await import('pdf-lib');const {Document,Packer,Paragraph,TextRun,ExternalHyperlink}=await import('docx');
 const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.Helvetica);pdf.addPage().drawText('Candidate test@example.com https://example.com Portfolio',{font,size:12});
 const scanned=await PDFDocument.create();scanned.addPage();
 const docx=await Packer.toBuffer(new Document({sections:[{children:[new Paragraph({children:[new TextRun('Candidate education and experience '),new ExternalHyperlink({link:'https://example.com/project',children:[new TextRun('Project')]})]})]}]}));
 const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 try{let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker');const page=await context.newPage();await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
 for(const [name,buffer,expected]of [['resume.pdf',Buffer.from(await pdf.save()),'test@example.com'],['resume.docx',docx,'Candidate education']] as const){if(await page.getByRole('button',{name:'Resumes',exact:true}).isVisible())await page.getByRole('button',{name:'Resumes',exact:true}).click();await page.getByLabel('Import document').setInputFiles({name,mimeType:'application/octet-stream',buffer});await expect(page.locator('#extracted')).toHaveValue(new RegExp(expected));await expect(page.locator('#review')).toContainText('https://example.com');await page.getByText('Finish onboarding',{exact:true}).click();await expect(page.getByRole('status')).toContainText('saved locally');}
 if(await page.getByRole('button',{name:'Resumes',exact:true}).isVisible())await page.getByRole('button',{name:'Resumes',exact:true}).click();await page.getByLabel('Import document').setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:Buffer.from(await scanned.save())});await expect(page.locator('#review')).toContainText('OCR');await page.getByText('Finish onboarding',{exact:true}).click();await expect(page.getByRole('status')).toContainText('saved locally');
 if(await page.getByRole('button',{name:'Resumes',exact:true}).isVisible())await page.getByRole('button',{name:'Resumes',exact:true}).click();await page.getByLabel('Import document').setInputFiles({name:'broken.pdf',mimeType:'application/pdf',buffer:Buffer.from('broken')});await expect(page.getByRole('status')).toContainText('Import failed');
 }finally{await context.close();}
});

test('structured onboarding, local geography, chips, preferences and restart persistence',async()=>{
 const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 try{let worker=context.serviceWorkers()[0];if(!worker)worker=await context.waitForEvent('serviceworker');const url=`chrome-extension://${new URL(worker.url()).host}/index.html`;let page=await context.newPage();await page.goto(url);
 await page.getByText('Continue without resume',{exact:true}).click();await page.getByRole('button',{name:'Finish onboarding',exact:true}).click();await page.locator('#profile > details > summary').filter({hasText:/^Skills/}).click();await page.getByLabel('Search Skills',{exact:true}).fill('Rea');await page.getByRole('button',{name:'React',exact:true}).click();await page.getByLabel('Search Skills',{exact:true}).fill('Custom Tool');await page.getByLabel('Search Skills',{exact:true}).press('Enter');
 await page.locator('#profile > details > summary').filter({hasText:/^Location/}).click();await page.getByLabel('City',{exact:true}).fill('Jaba');await page.getByRole('button',{name:'Jabalpur, Madhya Pradesh, India',exact:true}).click();await expect(page.getByLabel('Country',{exact:true})).toHaveValue('India');
 await page.locator('#profile > details > summary').filter({hasText:/^Education/}).click();await page.getByRole('button',{name:'Add education',exact:true}).click();await page.getByLabel('Institution',{exact:true}).fill('Synthetic University');
 await page.getByRole('button',{name:'Preferences',exact:true}).click();await page.getByLabel('Search Employment types',{exact:true}).fill('Intern');await page.getByRole('button',{name:'Internship',exact:true}).click();await page.getByText('Save preferences',{exact:true}).click();await expect(page.getByRole('status')).toContainText('saved locally');
 await page.close();page=await context.newPage();await page.goto(url);await page.locator('#profile > details > summary').filter({hasText:/^Skills/}).click();await expect(page.getByRole('button',{name:'Remove React',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Remove Custom Tool',exact:true})).toBeVisible();await page.getByRole('button',{name:'Remove React',exact:true}).click();await page.getByRole('button',{name:'Preferences',exact:true}).click();await expect(page.getByText('Save job preferences',{exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Remove Internship',exact:true})).toBeVisible();
 }finally{await context.close();}
});

test('candidate survives a complete browser restart and legacy profile migrates',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const dir=await mkdtemp(path.join(tmpdir(),'applypilot-test-'));const extension=path.resolve('dist');const options={channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]};let context=await chromium.launchPersistentContext(dir,options);
 try{let worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await worker.evaluate(async()=>{await chrome.storage.local.set({candidate:{version:1,profile:{name:'Legacy Candidate',email:'legacy@example.test',phone:'',skills:'React, React.js',education:'Legacy education notes',experience:'',location:'Old location',preferences:''},evidence:{},documents:[],projects:[]}});});const url=`chrome-extension://${new URL(worker.url()).host}/index.html`;let page=await context.newPage();await page.goto(url);await expect(page.locator('[name=name]')).toHaveValue('Legacy Candidate');await page.getByRole('button',{name:/^(Finish onboarding|Save profile)$/}).click();await expect(page.getByRole('status')).toContainText('saved locally');await context.close();context=await chromium.launchPersistentContext(dir,options);page=await context.newPage();await page.goto(url);await expect(page.locator('[name=name]')).toHaveValue('Legacy Candidate');await page.getByText('Previous profile notes (preserved)',{exact:true}).click();await expect(page.getByLabel('education',{exact:true})).toHaveValue('Legacy education notes');
 }finally{await context.close();await rm(dir,{recursive:true,force:true});}
});

test('resume-first single review, original download, conflicts, optional steps and editing',async()=>{
 const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const page=await context.newPage();await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
 await expect(page.getByRole('heading',{name:'Start with your resume'})).toBeVisible();await expect(page.locator('#profile')).toBeHidden();
 const buffer=Buffer.from('Alex Example\nalex@example.test\nTECHNICAL SKILLS\nC++, Python\nPROJECTS\nDemo | Python\nA demo project\nhttps://github.com/example/demo');
 await page.getByLabel('Import document').setInputFiles({name:'original.txt',mimeType:'text/plain',buffer});await expect(page.locator('#profile')).toBeVisible();await expect(page.locator('[name=name]')).toHaveCount(1);await expect(page.locator('[name=name]')).toHaveValue('Alex Example');await expect(page.locator('#extracted')).toBeHidden();await expect(page.locator('#profile')).toContainText('2 skills');
 await page.locator('[name=name]').fill('Corrected Name');await page.getByRole('button',{name:'Finish onboarding',exact:true}).click();await expect(page.getByRole('heading',{name:'Your profile'})).toBeVisible();await page.getByRole('button',{name:'Knowledge',exact:true}).click();await expect(page.getByLabel('Repository URL',{exact:true})).toHaveValue('https://github.com/example/demo');
 if(await page.getByRole('button',{name:'Resumes',exact:true}).isVisible())await page.getByRole('button',{name:'Resumes',exact:true}).click();await page.getByText('original.txt',{exact:true}).click();const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'Download original resume',exact:true}).click();const file=await downloaded;const {readFile}=await import('node:fs/promises');expect(await readFile((await file.path())!)).toEqual(buffer);
 await page.getByLabel('Import document').setInputFiles({name:'second.txt',mimeType:'text/plain',buffer:Buffer.from('Different Name\nother@example.test\nSKILLS\nReact')});await expect(page.locator('[name=name]')).toHaveValue('Corrected Name');await expect(page.locator('[name=email]')).toHaveValue('alex@example.test');await expect(page.locator('#review')).toContainText('Conflicting saved values preserved: name, email');await page.getByRole('button',{name:'Finish onboarding',exact:true}).click();await expect(page.getByRole('status')).toContainText('saved locally');await page.reload();await expect(page.locator('[name=name]')).toHaveValue('Corrected Name');await page.getByText('Personal information',{exact:true}).click();await page.locator('[name=phone]').fill('+1 555 123 4567');await page.getByRole('button',{name:/^(Finish onboarding|Save profile)$/}).click();await expect(page.getByRole('status')).toContainText('saved locally');await page.reload();await expect(page.locator('[name=phone]')).toHaveValue('+1 555 123 4567');
 await page.getByText('Data & privacy',{exact:true}).click();page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Delete all data',exact:true}).click();await expect(page.locator('#upload-section')).toBeVisible();expect(await page.evaluate(async()=>{const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('applypilot-files',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise<number>((resolve,reject)=>{const r=db.transaction('resumes').objectStore('resumes').count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}finally{db.close();}})).toBe(0);
 }finally{await context.close();}
});

test('actual PDF pipeline: repeated hyperlink labels, explicit technologies and unreviewed claims',async()=>{
 const {PDFDocument,StandardFonts,PDFName,PDFString}=await import('pdf-lib');const pdf=await PDFDocument.create();const pagePdf=pdf.addPage([600,800]);const font=await pdf.embedFont(StandardFonts.Helvetica);const lines=[['Alex Example',760],['alex@example.test',740],['EDUCATION',710],['Example University, Jabalpur',690],['B.Tech in Computer Science | 2020 - 2024',670],['TECHNICAL SKILLS',640],['Languages: C++, Zig',620],['Tools: Drizzle ORM, Bun',600],['PROJECTS',570],['Alpha | Zig',550],['A local application.',530],['GitHub',510],['Live demo',490],['Beta | C++',460],['Another application.',440],['GitHub',420],['Live demo',400],['AWARDS AND ACHIEVEMENTS',370],['- Hackathon winner',350],['- Contest finalist',330]] as const;
 for(const [text,y]of lines)pagePdf.drawText(text,{x:40,y,size:12,font});const annotations=[];for(const [y,url]of [[510,'https://github.com/example/alpha'],[490,'https://alpha.example.test'],[420,'https://github.com/example/beta'],[400,'https://beta.example.test']]as const)annotations.push(pdf.context.register(pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[39,y-2,110,y+14],Border:[0,0,0],A:{Type:'Action',S:PDFName.of('URI'),URI:PDFString.of(url)}})));pagePdf.node.set(PDFName.of('Annots'),pdf.context.obj(annotations));
 const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const page=await context.newPage();await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);const start=Date.now();await page.getByLabel('Import document').setInputFiles({name:'layout-regression.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});await expect(page.getByRole('button',{name:'Finish onboarding',exact:true})).toBeVisible();await expect(page.getByLabel('Institution',{exact:true})).toBeHidden();await page.getByRole('button',{name:'Finish onboarding',exact:true}).click();await expect(page.getByRole('heading',{name:'Your profile'})).toBeVisible();const k=await worker.evaluate(async()=>((await chrome.storage.local.get('candidate')).candidate as any).knowledge);const checks=[k.education[0].institution==='Example University',k.education[0].degree==='B.Tech',k.education[0].specialization==='Computer Science',k.skills.includes('Drizzle ORM'),!k.skills.includes('C'),k.achievements.length===2,k.projects[0].repository==='https://github.com/example/alpha',k.projects[1].repository==='https://github.com/example/beta',k.projects[0].liveDemo==='https://alpha.example.test/',k.projects[1].liveDemo==='https://beta.example.test/',!k.projects[0].technologies.includes('GitHub')];console.log(JSON.stringify({fixture:'generated-pdf-hyperlinks',correct:checks.filter(Boolean).length,incorrect:checks.filter(v=>!v).length,expected:checks.length,elapsedMs:Date.now()-start}));expect(checks.every(Boolean)).toBe(true);expect(k.provenance['projects.0'].origin).toBe('resume-extracted');expect(k.provenance.name.origin).toBe('user-reviewed');await page.getByText(/^Projects —/).click();await expect(page.getByText('Save projects',{exact:true})).toBeVisible();
 }finally{await context.close();}
});

test('PDF extraction keeps compound achievements out of skills and separates adjacent dates from links',async()=>{
 const {PDFDocument,StandardFonts,PDFName,PDFString}=await import('pdf-lib');
 const pdf=await PDFDocument.create();const p=pdf.addPage([600,800]);const font=await pdf.embedFont(StandardFonts.Helvetica);
 const draw=(text:string,x:number,y:number)=>p.drawText(text,{x,y,size:11,font});
 draw('Jordan Sample',40,760);
 draw('jordan@example.test',40,742);
 draw('TECHNICAL SKILLS',40,710);
 draw('Core CS: Data Structures & Algorithms, DBMS',40,692);
 draw('Languages: TypeScript, C++',40,674);
 draw('PROBLEM SOLVING & ACHIEVEMENTS',40,642);
 draw('- LeetCode Knight - Sample Contest 2026',40,624);
 draw('- Winner - Sample Hackathon 2025',40,606);
 draw('PROJECTS',40,574);
 draw('Video App | Live',40,556);
 const liveWidth=font.widthOfTextAtSize('Video App | Live',11);
 draw('Nov 2025',40+liveWidth+1,556);
 const annots=[
  pdf.context.register(pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[40+font.widthOfTextAtSize('Video App | ',11),554,40+liveWidth,568],Border:[0,0,0],A:{Type:'Action',S:PDFName.of('URI'),URI:PDFString.of('https://video-sample.vercel.app/')}})),
  pdf.context.register(pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[40,622,180,636],Border:[0,0,0],A:{Type:'Action',S:PDFName.of('URI'),URI:PDFString.of('https://certificate.example.test/c/hack-1')}}))
 ];
 p.node.set(PDFName.of('Annots'),pdf.context.obj(annots));
 const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const page=await context.newPage();await page.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
 await page.getByLabel('Import document').setInputFiles({name:'compound-resume.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});
 await expect(page.getByRole('button',{name:'Finish onboarding',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Finish onboarding',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('saved locally');
 const k=await worker.evaluate(async()=>((await chrome.storage.local.get('candidate')).candidate as any).knowledge);
 expect(k.skills).toEqual(expect.arrayContaining(['Data Structures & Algorithms','DBMS','TypeScript','C++']));
 expect(k.skills.some((s:string)=>/Core CS:|PROBLEM SOLVING|Regionalist|Winner|Hackathon/i.test(s))).toBe(false);
 expect(k.achievements).toHaveLength(2);
 expect(k.achievements[0].supportingLink).toBe('');
 expect(k.links.map((l:{url:string})=>l.url)).toEqual(['https://video-sample.vercel.app/','https://certificate.example.test/c/hack-1']);
 expect(k.links[0].type).toBe('Live demo');
 expect(k.links[1].type).toBe('Certificate');
 await page.getByText(/^Achievements —/).click();
 await expect(page.getByLabel('Move achievements 1 to section')).toBeVisible();
 await expect(page.getByLabel('Type',{exact:true}).first()).toHaveValue('Competitive Programming');
 await page.getByLabel('Type',{exact:true}).first().selectOption('Award');
 await page.getByText('Save achievements',{exact:true}).click();
 await expect(page.getByRole('status')).toContainText('saved locally');
 const updated=await worker.evaluate(async()=>((await chrome.storage.local.get('candidate')).candidate as any).knowledge);
 expect(updated.achievements[0].type).toBe('Award');
 expect(updated.provenance['achievements.0'].origin).toBe('user-reviewed');
 await page.getByText(/^Professional profiles —/).click();
 await expect(page.locator('#profile')).toContainText('1 unassigned link');
 await page.getByText('Data & privacy',{exact:true}).click();
 await expect(page.locator('#storage-info')).toContainText('Local storage used:');
 }finally{await context.close();}
});

test('Phase 2: detects mock application fields, ignores passwords, tracks dynamic and multi-step changes',async()=>{
 const http=await import('node:http');
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(path.resolve('mock/index.html'),'utf8');
 const server=http.createServer((_req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(html);});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {port}=server.address() as {port:number};
 const mockUrl=`http://127.0.0.1:${port}/`;
 const extension=path.resolve('dist');
 const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const mockPage=await context.newPage();
  await mockPage.goto(mockUrl);
  // Wait for content script to load cleanly on localhost mock fixture.
  await mockPage.waitForTimeout(300);
  const scanTab=()=>worker.evaluate(async url=>{
   const tabs=await chrome.tabs.query({url});
   return await chrome.tabs.sendMessage(tabs[0].id!,{type:'applypilot:scan'});
  },mockUrl);
  const initial=await scanTab();
  expect(initial.ok).toBe(true);
  const result=initial.result;
  expect(result.summary.isApplicationForm).toBe(true);
  expect(JSON.stringify(result)).not.toContain('never-read-this');
  const byLabel=(label:string)=>result.fields.find((f:any)=>f.label===label);
  const checks=[
   byLabel('Full name')?.canonical==='fullName',
   byLabel('E-mail')?.canonical==='email',
   byLabel('Phone number')?.canonical==='phone'&&byLabel('Phone number')?.existingValue===true,
   byLabel('Location')?.canonical==='location'&&byLabel('Location')?.options?.length===2,
   byLabel('Willing to relocate')?.canonical==='relocation',
   byLabel('availability')?.canonical==='availability'&&byLabel('availability')?.options?.length===2,
   byLabel('Resume')?.canonical==='resume',
   byLabel('Tell us more')?.canonical==='openQuestion',
   byLabel('Account password')?.status==='ignored',
   byLabel('Custom unsupported selector')?.status==='unsupported',
   byLabel('Ambiguous: code')?.status==='ambiguous',
   !byLabel('Portfolio')
  ];
  console.log(JSON.stringify({fixture:'mock-application-phase2',correct:checks.filter(Boolean).length,incorrect:checks.filter(v=>!v).length,expected:checks.length,latencyMs:result.latencyMs}));
  expect(checks.every(Boolean)).toBe(true);
  // Existing value must remain untouched (read-only Phase 2).
  await expect(mockPage.getByLabel('Phone number')).toHaveValue('Existing user value');
  // Multi-step reveal and dynamic field insertion.
  await mockPage.getByRole('button',{name:'Next step'}).click();
  await mockPage.getByRole('button',{name:'Add dynamic field'}).click();
  const after=await scanTab();
  expect(after.result.fields.some((f:any)=>f.label==='Portfolio'&&f.canonical==='portfolio')).toBe(true);
  expect(after.result.fields.some((f:any)=>f.label==='Dynamic question'&&f.status==='ambiguous')).toBe(true);
  // Toolbar badge and clean floating popup appear automatically.
  await expect(mockPage.locator('[data-applypilot-indicator]')).toBeVisible();
  const badge=await worker.evaluate(async url=>{
   const tabs=await chrome.tabs.query({url});
   return await chrome.action.getBadgeText({tabId:tabs[0].id!});
  },mockUrl);
  expect(badge).toBe(String(result.summary.active));
  // Save a candidate profile with a resume file, then open ApplyPilot and autofill after clicking the button.
  const extPage=await context.newPage();
  await extPage.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);
  await extPage.getByLabel('Import document').setInputFiles({
   name:'jordan-resume.txt',
   mimeType:'text/plain',
   buffer:Buffer.from('Jordan Sample\njordan@example.test\nhttps://jordan.example.test')
  });
  await expect(extPage.getByRole('button',{name:'Finish onboarding',exact:true})).toBeVisible();
  await extPage.getByRole('button',{name:'Finish onboarding',exact:true}).click();
  await expect(extPage.getByRole('status')).toContainText('saved locally');
  await extPage.getByRole('button',{name:'Preferences',exact:true}).click();
  await extPage.getByLabel('relocation',{exact:true}).fill('Yes');
  await extPage.getByLabel('notice period',{exact:true}).fill('Immediate');
  await extPage.getByLabel('Search Work modes',{exact:true}).fill('Remote');
  await extPage.getByRole('button',{name:'Remote',exact:true}).click();
  await extPage.getByRole('button',{name:'Save preferences',exact:true}).click();
  await expect(extPage.getByRole('status')).toContainText('saved locally');
  // Confirm extracted links was pre-checked during Finish onboarding; no manual worker override needed.
  // Reopening on a tab with a detected form jumps directly to This application (no debug jargon).
  await worker.evaluate(async url=>{
   const tabs=await chrome.tabs.query({url});
   await chrome.storage.session.set({openToScannerTabId:tabs[0].id});
  },mockUrl);
  await extPage.reload();
  await expect(extPage.locator('#autofill-btn')).toBeVisible();
  await expect(extPage.getByRole('button',{name:'Preferences',exact:true})).toBeHidden();
  await expect(extPage.getByRole('button',{name:'Resumes',exact:true})).toBeHidden();
  await expect(extPage.getByRole('button',{name:'Knowledge',exact:true})).toBeHidden();
  await expect(extPage.locator('#scan-results')).not.toContainText('confidence');
  await expect(extPage.locator('#scan-results')).not.toContainText('autocomplete=');
  await expect(extPage.locator('#scan-results')).not.toContainText('Account password');
  await expect(extPage.locator('#scan-results')).not.toContainText('Ambiguous: code');
  await expect(extPage.locator('#scan-results')).not.toContainText('Custom unsupported selector');
  await expect(extPage.locator('#scan-results')).toContainText('Jordan Sample');
  await expect(extPage.locator('#scan-results')).toContainText('jordan-resume.txt');
  // Opening the panel removes the floating page popup automatically.
  await expect(mockPage.locator('[data-applypilot-indicator]')).toBeHidden();
  // Click Autofill and verify values actually fill while Phone number keeps its existing value.
  await extPage.locator('#autofill-btn').click();
  await expect(extPage.getByRole('status')).toContainText('Filled');
  await expect(extPage.getByLabel('Answer Full name')).toHaveCount(0);
  await expect(extPage.getByRole('button',{name:'Save for future applications Full name'})).toHaveCount(0);
  await expect(mockPage.getByLabel('Full name')).toHaveValue('Jordan Sample');
  await expect(mockPage.getByLabel('E-mail')).toHaveValue('jordan@example.test');
  await expect(mockPage.getByLabel('Phone number')).toHaveValue('Existing user value');
  await expect(mockPage.getByLabel('Location')).toHaveValue('Remote');
  await expect(mockPage.getByLabel('Willing to relocate')).toBeChecked();
  await expect(mockPage.getByLabel('Portfolio')).toHaveValue('https://jordan.example.test/');
  const uploadedCount=await mockPage.getByLabel('Resume').evaluate(el=>(el as HTMLInputElement).files?.length||0);
  expect(uploadedCount).toBe(1);
  await expect(mockPage.getByLabel('Account password')).toHaveValue('never-read-this');
 }finally{
  await context.close();
  await new Promise<void>(resolve=>server.close(()=>resolve()));
 }
});

test('Phase 2: detects late-rendering SPA forms and shows floating popup automatically',async()=>{
 const http=await import('node:http');
 const spaHtml=`<!doctype html><html lang="en"><title>SPA job board</title><main id="root">Loading…</main><script>setTimeout(()=>{document.getElementById('root').innerHTML='<form><label>Full name<input autocomplete="name"></label><label>Email<input type="email"></label><label>Resume<input type="file"></label></form>';},400);</script></html>`;
 const server=http.createServer((_req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(spaHtml);});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {port}=server.address() as {port:number};
 const url=`http://127.0.0.1:${port}/`;
 const extension=path.resolve('dist');
 const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const page=await context.newPage();
  await page.goto(url);
  await expect(page.locator('[data-applypilot-indicator]')).toBeVisible({timeout:5000});
  const badge=await worker.evaluate(async u=>{
   const tabs=await chrome.tabs.query({url:u});
   return await chrome.action.getBadgeText({tabId:tabs[0].id!});
  },url);
  expect(badge).toBe('3');
 }finally{
  await context.close();
  await new Promise<void>(resolve=>server.close(()=>resolve()));
 }
});

test('autofill reliability: stable targets, delayed rejection, selected values and live profile updates',async()=>{
 const http=await import('node:http');const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end(`<form><label>Mobile number<input id="phone" type="tel"></label><label>Current city<select id="city"><option value="">Choose</option><option>Jabalpur</option></select></label><label>State<select id="state"><option>Madhya Pradesh</option><option>Other</option></select></label><label>Full name<input id="name"></label><label>Email<input id="email" type="email"></label><label>Willing to relocate<input id="relocate" type="checkbox" checked></label></form><script>document.querySelector('#email').addEventListener('input',e=>setTimeout(()=>e.target.value='',40));</script>`);});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${(server.address()as any).port}/`;const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});try{
 const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const page=await context.newPage();await page.goto(url);const send=(msg:any)=>worker.evaluate(async({url,msg})=>{const [tab]=await chrome.tabs.query({url});return chrome.tabs.sendMessage(tab.id!,msg,{frameId:0});},{url,msg});await expect(page.locator('[data-applypilot-indicator]')).toBeVisible();const scan=await send({type:'applypilot:scan'});const field=(label:string)=>scan.result.fields.find((f:any)=>f.label===label);await page.evaluate(()=>{const label=document.createElement('label');label.textContent='Unrelated';label.append(document.createElement('input'));document.querySelector('form')!.prepend(label);});await page.waitForTimeout(500);
 const result=await send({type:'applypilot:fill',items:[{key:field('Mobile number').key,type:'tel',value:'+91 9876543210'},{key:field('Email').key,type:'email',value:'test@example.test'},{key:field('State').key,type:'select',value:'Other'},{key:field('Willing to relocate').key,type:'checkbox',value:'false'}]});await expect(page.locator('#phone')).toHaveValue('+91 9876543210');await expect(page.locator('#email')).toHaveValue('');await expect(page.locator('#state')).toHaveValue('Madhya Pradesh');await expect(page.locator('#relocate')).toBeChecked();expect(result.results.find((r:any)=>r.key===field('Email').key).ok).toBe(false);
 const ext=await context.newPage();await ext.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);await worker.evaluate(async()=>{await chrome.storage.local.set({candidate:{version:1,knowledge:{name:'Saved Person',email:'saved@example.test',phone:'+91 1111111111',location:{city:'Jabalpur',state:'Madhya Pradesh',country:'India'},skills:[],education:[],experience:[],links:[],projects:[],achievements:[],preferences:{},provenance:{},legacy:{}},documents:[],projects:[]}});});await ext.reload();await ext.getByRole('button',{name:'This application',exact:true}).click();await expect(ext.locator('#scan-results')).toContainText('Saved Person');await worker.evaluate(async()=>{const {candidate}=await chrome.storage.local.get('candidate')as any;candidate.knowledge.name='Updated Person';await chrome.storage.local.set({candidate});});await expect(ext.locator('#scan-results')).toContainText('Updated Person');await ext.locator('#autofill-btn').click();await expect(page.locator('#name')).toHaveValue('Updated Person');await expect(page.locator('#city')).toHaveValue('Jabalpur');
 }finally{await context.close();await new Promise<void>(r=>server.close(()=>r()));}
});

test('autofill targets the scanned iframe without filling the parent page',async()=>{const http=await import('node:http');const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end(req.url==='/frame'?'<form><label>Full name<input></label><label>Email<input type="email"></label><label>Mobile number<input type="tel"></label></form>':'<label>Email<input type="email" id="parent-email"></label><iframe src="/frame" style="width:600px;height:400px"></iframe>');});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${(server.address()as any).port}/`;const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const page=await context.newPage();await page.goto(url);await worker.evaluate(async()=>{await chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{name:'Frame Person',email:'frame@example.test',phone:'+1 555 123 4567'},documents:[],projects:[]}});});const ext=await context.newPage();await ext.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);await ext.getByRole('button',{name:'This application',exact:true}).click();await expect(ext.locator('#autofill-btn')).toBeVisible();await ext.locator('#autofill-btn').click();await expect(page.frameLocator('iframe').getByLabel('Mobile number')).toHaveValue('+1 555 123 4567');await expect(page.frameLocator('iframe').getByLabel('Email',{exact:true})).toHaveValue('frame@example.test');await expect(page.locator('#parent-email')).toHaveValue('');}finally{await context.close();await new Promise<void>(r=>server.close(()=>r()));}});

test('two-way workspace: manual website values, consent, panel fill and exact answer reuse',async()=>{const http=await import('node:http');const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<form><label>Full name<input></label><label>Email<input type="email"></label><label>Phone<input type="tel"></label><label>Current location<input id="location"></label><label>Willing to relocate<input type="checkbox" id="relocate"></label><label>Why this company?<textarea id="why"></textarea></label></form><input type="password" aria-label="Password" value="never-capture-me">');});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${(server.address()as any).port}/`;const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await worker.evaluate(async()=>{await chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{name:'Test Person',phone:'+91 9876543210'},documents:[],projects:[]}});});const page=await context.newPage();await page.goto(url);const ext=await context.newPage();await ext.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);await ext.getByRole('button',{name:'This application',exact:true}).click();await expect(ext.locator('#scan-results')).toContainText('+91 9876543210');await page.locator('#location').fill('Jabalpur');await expect(ext.locator('#scan-results')).toContainText('Jabalpur');const before=await worker.evaluate(async()=>((await chrome.storage.local.get('candidate')).candidate as any).knowledge);expect(before.legacy?.location).toBeUndefined();await ext.locator('.af-existing-details > summary').click();await ext.getByRole('button',{name:'Save for future applications Current location',exact:true}).click();await expect.poll(()=>worker.evaluate(async()=>((await chrome.storage.local.get('candidate')).candidate as any).knowledge.legacy.location)).toBe('Jabalpur');await ext.getByLabel('Answer Willing to relocate',{exact:true}).selectOption('true');await ext.getByRole('button',{name:'Save & Autofill Willing to relocate',exact:true}).click();await expect(page.locator('#relocate')).toBeChecked();await ext.getByLabel('Answer Why this company?',{exact:true}).fill('The role matches my goals.');await ext.getByRole('button',{name:'Save & Autofill Why this company?',exact:true}).click();await expect(page.locator('#why')).toHaveValue('The role matches my goals.');await page.reload();await expect(ext.getByLabel('Answer Why this company?',{exact:true})).toHaveValue('The role matches my goals.');await expect(ext.locator('#scan-results')).not.toContainText('never-capture-me');}finally{await context.close();await new Promise<void>(r=>server.close(()=>r()));}});

test('Northstar continuous consent fills newly revealed approved fields and stops when disabled',async()=>{const http=await import('node:http');const {readFile}=await import('node:fs/promises');const html=await readFile(path.resolve('mock/index.html'),'utf8');const server=http.createServer((_q,r)=>{r.setHeader('content-type','text/html; charset=utf-8');r.end(html);});await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${(server.address()as any).port}/`;const extension=path.resolve('dist');const context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});try{const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await worker.evaluate(async()=>chrome.storage.local.set({candidate:{version:1,onboardingStarted:true,knowledge:{name:'Northstar Candidate',email:'candidate@example.test',phone:'+91 9876543210',location:{city:'Jabalpur'},links:[{type:'Portfolio',url:'https://portfolio.example.test'},{type:'Certificate',url:'https://certificate.example.test'}],preferences:{noticePeriod:'Immediate',relocation:'Yes'},provenance:{'links.0':{origin:'user-reviewed'},'links.1':{origin:'resume-extracted'}}},documents:[],projects:[]}}));const site=await context.newPage();await site.goto(url);const panel=await context.newPage();await panel.goto(`chrome-extension://${new URL(worker.url()).host}/index.html`);await panel.getByRole('button',{name:'This application',exact:true}).click();const toggle=panel.getByLabel('Autofill new fields during this application',{exact:true});await expect(toggle).not.toBeChecked();await panel.locator('#autofill-btn').click();await expect(site.getByLabel('Full name',{exact:true})).toHaveValue('Northstar Candidate');await expect(site.getByLabel('E-mail',{exact:true})).toHaveValue('candidate@example.test');await expect(site.getByLabel('Immediately',{exact:true})).toBeChecked();await expect(site.getByLabel('Willing to relocate',{exact:true})).toBeChecked();await toggle.check();await site.getByRole('button',{name:'Next step',exact:true}).click();await expect(site.getByLabel('Portfolio',{exact:true})).toHaveValue('https://portfolio.example.test');await expect(panel.locator('#locate-submit-btn')).toBeVisible();await panel.locator('#locate-submit-btn').click();await expect(panel.getByRole('status')).toContainText('Preview completion');await expect(site.locator('#result')).toHaveText('');await toggle.uncheck();await site.evaluate(()=>{const l=document.createElement('label');l.textContent='City';l.append(document.createElement('input'));document.querySelector('#application')!.append(l);});await expect(panel.locator('#scan-results')).toContainText('City');await expect(panel.locator('#scan-results')).toContainText('Jabalpur');await site.waitForTimeout(600);await expect(site.getByLabel('City',{exact:true})).toHaveValue('');await expect(panel.locator('#scan-results')).not.toContainText('Draft — not applied');await panel.getByLabel('Answer Tell us more',{exact:true}).fill('');await panel.getByRole('button',{name:'Save & Autofill Tell us more',exact:true}).click();await expect(panel.getByRole('status')).toContainText('Invalid Tell us more: Please enter an answer.');await panel.getByLabel('Answer Tell us more',{exact:true}).fill('One-off answer');await panel.getByRole('button',{name:'Fill now Tell us more',exact:true}).click();await expect(site.getByLabel('Tell us more',{exact:true})).toHaveValue('One-off answer');await expect(panel.getByLabel('Answer Tell us more',{exact:true})).toHaveCount(0);const storedAnswers=await worker.evaluate(async()=>await chrome.storage.local.get('approvedAnswers'));expect(JSON.stringify(storedAnswers||{})).not.toContain('One-off answer');await toggle.check();await site.reload();await expect(toggle).not.toBeChecked();}finally{await context.close();await new Promise<void>(r=>server.close(()=>r()));}});
