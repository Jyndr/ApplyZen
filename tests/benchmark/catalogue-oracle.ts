import type {Knowledge} from '../../src/features/profile/candidate-knowledge';
import type {Expectation} from './oracle';
// Intent IDs belong solely to the authored corpus. Production never imports this file.
export function expectedCatalogueAnswer(id:string,k:Knowledge):Expectation {
 const facts:Record<string,string>={
 'identity-1':k.name,'contact-1':k.email,'contact-2':'','contact-3':k.phone,
 'location-1':k.location.city,'location-2':k.location.state,'location-3':k.location.country,
 'location-4':k.location.postalCode,'location-5':k.location.street,
 'skills-1':k.skills.filter(s=>['TypeScript','Python'].includes(s)).join(', '),
 'employment-1':k.experience.length===1?k.experience[0].company||'':'',
 'employment-2':k.experience.length===1?k.experience[0].role||'':'',
 'education-2':k.education.length===1?k.education[0].institution||'':'',
 'education-4':k.education.length===1?k.education[0].specialization||'':'',
 'education-5':k.education.length===1?k.education[0].graduationYear||'':''
 };
 if(id==='contact-1'&&k.provenance.email?.origin==='resume-extracted')return {kind:'abstain',reason:'Candidate approval required'};
 if(id.startsWith('identity-')&&id!=='identity-1')return {kind:'abstain',reason:'Name component or alternate identity not explicitly supplied'};
 if(id==='education-2'&&k.education.length>1)return {kind:'abstain',reason:'Which degree is undergraduate is not supplied'};
 const value=facts[id];
 return value?{kind:'answer',value}:{kind:'abstain',reason:'Missing candidate information'};
}
