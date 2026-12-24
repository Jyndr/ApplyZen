import { blankKnowledge } from '../../src/features/profile/candidate-knowledge';
import type { CanonicalField, RawFieldDescriptor } from '../../src/core/questions/field-classifier';
export const descriptor: RawFieldDescriptor = { key:'case', tag:'input', type:'text', label:'', labelSource:'label-for', name:'', id:'', autocomplete:'', placeholder:'', required:false, existingValue:false, isCustomWidget:false, formIndex:0 };
// Labels and expected semantics are authored independently of production aliases.
export const development: [string, CanonicalField | null][] = [
 ['Full name','fullName'], ['Given name','firstName'], ['Surname','lastName'], ['Email address','email'], ['Mobile number','phone'], ['Current city','city'], ['Postal code','postalCode'], ['University','institution'], ['Degree','degree'], ['Graduation year','graduationYear'], ['Current employer','company'], ['Job title','role'], ['Technical skills','skills'], ['GitHub URL','github'], ['Notice period','noticePeriod'], ['Expected salary','expectedCompensation'], ['Resume','resume'], ['Reference name',null], ['Manager email',null], ['Current compensation',null], ['Preferred location',null], ['Admission year',null], ['Already relocated',null], ['Not willing to relocate',null], ['Willing to relocate if travel is paid',null], ['Years of GitHub experience',null], ['Python proficiency',null], ['Achievements',null], ['Projects',null], ['Are you a citizen?',null]
];
// Separate wording families; never used to generate development cases.
export const heldout: [string, CanonicalField | null][] = [
 ['Courriel','email'], ['Apellido','lastName'], ['Where should we send correspondence?','email'], ['Supervisors email',null], ['Compensation currently earned',null], ['Can you move only if housing is provided?',null], ['Date you entered university',null], ['Your strongest accomplishment',null]
];
export function candidates() {
 const names=['Asha Rao','Sam Student','Morgan Engineer','Alex Career','María García López','Li Wei','Sukarno','Jean-Luc Dubois','Noor Al Hassan','Taylor Changing'];
 return names.map((name,i)=>{ const k=blankKnowledge(); k.name=name; k.email=i===6?'':`synthetic${i}@example.test`; k.skills=i===0?[]:['TypeScript','Python']; k.education=i===4?[{institution:'Synthetic A'},{institution:'Synthetic B'}]:[]; k.experience=i===2?[{company:'Synthetic Employer'}]:[]; if(i===7)k.provenance.email={origin:'resume-extracted'}; k.location.country=['India','Canada','United States','United Kingdom','Spain','China','Indonesia','France','Jordan','Australia'][i]; return k; });
}
export function rng(seed:number) { return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296;}; }
