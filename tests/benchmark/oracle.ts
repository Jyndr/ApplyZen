import type { Knowledge } from '../../src/features/profile/candidate-knowledge';
export type FailureCategory = 'Incorrect question extraction' | 'Incorrect classification' | 'Missing deterministic logic' | 'Missing candidate information' | 'Incorrect knowledge retrieval' | 'Unsupported website controls' | 'Website security restrictions' | 'Genuine need for AI reasoning or generation';
export type Expectation = {kind:'answer'; value:string} | {kind:'abstain'; reason:string};
export interface AnswerCase {id:string;question:string;canonical:string|null; expected:Expectation}
/** Independent fixture oracle: deliberately does not call classification or resolution code. */
export function answerCases(k:Knowledge):AnswerCase[] {
 const fact=(id:string,question:string,canonical:string,value:string,unapproved=false):AnswerCase=>({id,question,canonical,expected:!value?{kind:'abstain',reason:'Missing candidate information'}:unapproved?{kind:'abstain',reason:'Candidate approval required'}:{kind:'answer',value}});
 return [
 fact('identity','Full name','fullName',k.name),
 fact('email','Email address','email',k.email,k.provenance.email?.origin==='resume-extracted'),
 fact('country','Country','country',k.location.country),
 fact('skills','Technical skills','skills',k.skills.join(', ')),
 ...['Manager email','Reference name','Current compensation','Preferred location','Admission year','Already relocated','Not willing to relocate','Willing to relocate if travel is paid','Years of GitHub experience','Python proficiency','Are you a citizen?'].map((question,index):AnswerCase=>({id:`unknown-${index}`,question,canonical:null,expected:{kind:'abstain',reason:'Missing candidate information'}}))
 ];
}
