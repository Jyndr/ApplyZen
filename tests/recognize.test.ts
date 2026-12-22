import {it,expect} from 'vitest';
import {normalize,recognize} from '../src/recognize';
import {canonicalSkill,skillSuggestions,extractSkills,unique} from '../src/catalog';
import {blankKnowledge,mergeKnowledge,reviewed} from '../src/knowledge';
import {layoutText} from '../src/layout';
it('matches skills and aliases without substring duplicates',()=>{expect(skillSuggestions('Rea')).toEqual(expect.arrayContaining(['React','React Native']));expect(skillSuggestions('Mon')).toContain('MongoDB');expect(skillSuggestions('Py')).toEqual(expect.arrayContaining(['Python','PyTorch']));expect(unique(['React','react'])).toHaveLength(1);expect(canonicalSkill('reactjs')).toBe('React');expect(extractSkills('JavaScript React.js Python')).not.toContain('Java');expect(canonicalSkill('My Custom Tool')).toBe('My Custom Tool');});
it('normalizes known headings without altering names or genuine words',()=>{expect(normalize('T ECHNICAL S KILLS\nMary Ann\nRe act')).toBe('Technical Skills\nMary Ann\nRe act');});
it('recognizes structured multi-entry synthetic resume and measures fields',()=>{
 const raw=`Alex Morgan\nalex@example.test | +91 9876543210\nLocation: Jabalpur, Madhya Pradesh, India\nT ECHNICAL S KILLS\nPython, React.js, MongoDB\nEDUCATION\nExample University\nBachelor in Computer Science\n2020 - 2024\nCGPA: 8.5\n\nSecond College\nMaster in Computing\n2024 - 2026\nPROJECTS\nTask App | React\nBuilt a task dashboard using React and MongoDB.\nhttps://github.com/example/task\n\nData Tool | Python\nProcesses CSV files using Python.\nEXPERIENCE\nDeveloper at Example Company\nInternship\nBuilt internal tools.\nACHIEVEMENTS\nHackathon finalist\nAwarded second place.`;
 const start=performance.now();const {knowledge:k}=recognize(raw,['https://linkedin.com/in/example']);const checks=[k.name==='Alex Morgan',k.email==='alex@example.test',k.phone==='+91 9876543210',k.location.city==='Jabalpur',k.skills.includes('React'),k.education.length===2,k.education[0].graduationYear==='2024',k.projects.length===2,k.projects[0].repository==='https://github.com/example/task',k.experience[0].company==='Example Company',k.achievements.length===1,k.links.some(l=>l.type==='LinkedIn')];
 console.log(JSON.stringify({fixture:'synthetic-multi-entry',correct:checks.filter(Boolean).length,incorrect:checks.filter(v=>!v).length,expected:checks.length,latencyMs:performance.now()-start}));expect(checks.every(Boolean)).toBe(true);expect(k.projects[0].personalContributions).toBe('');
});
it('preserves saved conflicts and requires explicit provenance approval',()=>{const saved=blankKnowledge();saved.name='Saved';const extracted=recognize('New Person\nnew@example.test').knowledge;const merged=mergeKnowledge(saved,extracted);expect(merged.knowledge.name).toBe('Saved');expect(merged.conflicts).toContain('name');expect(merged.knowledge.provenance.email.origin).toBe('resume-extracted');expect(reviewed(merged.knowledge,'source').provenance.email.origin).toBe('user-reviewed');});
it('does not guess ambiguous email or contributions',()=>{expect(recognize('a@example.test b@example.test').knowledge.email).toBe('');expect(recognize('').knowledge.education).toEqual([]);});
it('orders two-column geometry without interleaving',()=>{const items=[];for(let i=0;i<4;i++){items.push({str:'Left'+i,transform:[1,0,0,1,30,700-i*20],width:70,height:12,hasEOL:true});items.push({str:'Right'+i,transform:[1,0,0,1,340,700-i*20],width:70,height:12,hasEOL:true});}const result=layoutText(items,600);expect(result.twoColumns).toBe(true);expect(result.text.indexOf('Left3')).toBeLessThan(result.text.indexOf('Right0'));});
it('recognizes alternate headings and exact dates without manufacturing partial dates',()=>{const k=recognize('Sam Lee\nsam@example.test\nPROFESSIONAL EXPERIENCE\nEngineer at Sample Labs\n2023-01-01 - 2024-06-30\nBuilt tooling.\nCERTIFICATIONS\nCloud fundamentals\nACADEMIC QUALIFICATIONS\nSample Institute\nB.Tech Computer Science\n2022').knowledge;expect(k.experience[0].startDate).toBe('2023-01-01');expect(k.experience[0].endDate).toBe('2024-06-30');expect(k.achievements[0].type).toBe('Certification');expect(k.education[0].graduationYear).toBe('2022');});
it('retains wrapped project descriptions and never joins arbitrary word fragments',()=>{const k=recognize('PROJECTS\nCatalog | Python\nA tool to process\nlarge data files.\nTECHNICAL SKILLS\nPyTorch').knowledge;expect(k.projects[0].description).toContain('large data files.');expect(k.skills).toContain('PyTorch');});
it('does not infer C from C++ or C#',()=>{expect(extractSkills('C++ C#')).toEqual(['C++','C#']);expect(extractSkills('C, C++, C#')).toEqual(['C','C++','C#']);});
it('separates education fields, keeps explicit unknown skills and separates achievement bullets',()=>{const k=recognize('Alex Example\nEDUCATION\nExample University, Jabalpur\nB.Tech in Computer Science | 2020 - 2024\nSKILLS\nLanguages: C++, Zig, Elixir\nTools: Bun, Drizzle ORM\nAWARDS AND ACHIEVEMENTS\n• Winner of Example Hackathon\n• Finalist in Example Contest\nPROJECTS\nDemo | Zig\nGitHub https://github.com/example/demo\nLive demo https://demo.example.test').knowledge;expect(k.education[0].institution).toBe('Example University');expect(k.education[0].degree).toBe('B.Tech');expect(k.education[0].specialization).toBe('Computer Science');expect(k.education[0].graduationYear).toBe('2024');expect(k.skills).toContain('Drizzle ORM');expect(k.skills).not.toContain('C');expect(k.projects[0].technologies).not.toContain('GitHub');expect(k.achievements).toHaveLength(2);});
it('associates repeated PDF link labels by position and leaves ambiguous annotations unassigned',async()=>{const {associateAnnotations}=await import('../src/layout');const items=[700,500].map(y=>({str:'GitHub',transform:[1,0,0,1,50,y],width:50,height:12,hasEOL:true}));const result=associateAnnotations(items,[{url:'https://github.com/a/one',rect:[48,697,103,713]},{url:'https://github.com/a/two',rect:[48,497,103,513]},{url:'https://unknown.test',rect:[200,200,230,230]}]);expect(result.items[0].str).toContain('/one');expect(result.items[1].str).toContain('/two');expect(result.uncertain).toBe(1);expect(items[0].str).toBe('GitHub');});
it('prevents compound achievement headings and bullets from leaking into skills',()=>{
 const raw=`Alex Example\nalex@example.test\nTECHNICAL SKILLS\nCore CS: Data Structures & Algorithms, DBMS\nLanguages: C++, TypeScript\nPROBLEM SOLVING & ACHIEVEMENTS\n– Regionalist – Example Contest 2026\nrepresenting Example Institute.\n– LeetCode Knight (Max Rating: 1900+)\nCodeforces Pupil (Max Rating: 1300+).\n– Winner – Sample Hackathon 2025`;
 const {knowledge:k}=recognize(raw,[]);
 expect(k.skills).toEqual(expect.arrayContaining(['Data Structures & Algorithms','DBMS','C++','TypeScript']));
 expect(k.skills.some(s=>/Core CS:|PROBLEM SOLVING|Regionalist|representing|LeetCode|Codeforces|Winner|Hackathon/i.test(s))).toBe(false);
 expect(k.achievements).toHaveLength(3);
 expect(k.achievements[0].title).toBe('Regionalist – Example Contest 2026');
});
it('never glues adjacent date text onto PDF annotation URLs and classifies links',async()=>{
 const {associateAnnotations}=await import('../src/layout');
 const {classifyLink}=await import('../src/recognize');
 const items=[
  {str:'Live',transform:[1,0,0,1,40,700],width:25,height:12,hasEOL:false},
  {str:'Nov 2025',transform:[1,0,0,1,65,700],width:50,height:12,hasEOL:true}
 ];
 const associated=associateAnnotations(items,[{url:'https://sample-app.vercel.app/',rect:[39,697,66,713]}]);
 const ordered=layoutText(associated.items,600);
 expect(ordered.text).toContain('https://sample-app.vercel.app/ Nov 2025');
 expect(ordered.text).not.toContain('vercel.app/Nov');
 const {knowledge:k}=recognize(ordered.text,['https://sample-app.vercel.app/','https://sample-app.vercel.app','https://codolio.com/profile/demo','https://certificate.example.test/c/123']);
 expect(k.links.map(l=>l.url)).toEqual(['https://sample-app.vercel.app/','https://codolio.com/profile/demo','https://certificate.example.test/c/123']);
 expect(classifyLink('https://sample-app.vercel.app/')).toBe('Live demo');
 expect(classifyLink('https://codolio.com/profile/demo')).toBe('Coding profile');
 expect(classifyLink('https://certificate.example.test/c/123')).toBe('Certificate');
});
it('never classifies competitive programming as certifications or attaches mismatched certificate links',()=>{
 const raw=`Alex Example\nACHIEVEMENTS & CERTIFICATIONS\n– LeetCode Knight (Max Rating: 1900+)\nCodeforces Pupil (Max Rating: 1300+).\nhttps://certificate.example.test/c/hackathon-123\n– Winner – Sample Hackathon 2025\nhttps://certificate.example.test/c/hackathon-123\n– AWS Certified Cloud Practitioner https://certificate.example.test/c/aws-456`;
 const {knowledge:k,warnings,engine}=recognize(raw,['https://certificate.example.test/c/hackathon-123','https://certificate.example.test/c/aws-456']);
 expect(engine).toBe('deterministic');
 expect(k.achievements).toHaveLength(3);
 expect(k.achievements[0].type).toBe('Competitive Programming');
 expect(k.achievements[0].supportingLink).toBe('');
 expect(k.achievements[1].type).toBe('Hackathon');
 expect(k.achievements[1].supportingLink).toBe('');
 expect(k.achievements[2].type).toBe('Certification');
 expect(k.achievements[2].supportingLink).toBe('https://certificate.example.test/c/aws-456');
 expect(k.links.some(l=>l.url==='https://certificate.example.test/c/hackathon-123')).toBe(true);
 expect(warnings.some(w=>/ambiguous link association/i.test(w))).toBe(true);
 expect(k.provenance['achievements.0'].origin).toBe('resume-extracted');
});
