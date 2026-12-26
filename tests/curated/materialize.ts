import data from './specifications.json' with { type: 'json' };
import {blankKnowledge} from '../../src/features/profile/candidate-knowledge';
import {descriptor} from '../benchmark/corpus';
export {data};
export function candidate() {
 const f=data.fixture,k=blankKnowledge();
 k.name=f.identity.legal_name;k.firstName=f.identity.given_name;k.lastName=f.identity.family_name;
 k.email=f.contact.personal_email;k.phone=f.contact.international_phone;
 k.location={country:f.residence.country,state:f.residence.state,city:f.residence.city,postalCode:f.residence.postal_code,street:f.residence.street};
 k.skills=[...f.skills];
 k.links=Object.entries(f.links).map(([type,url])=>({type:type==='coding'?'Coding profile':type,url}));
 k.education=f.education.map(e=>({institution:e.institution,status:e.status,degree:e.degree,specialization:e.major||'',graduationYear:e.expected_end?.slice(0,4)||e.end?.slice(0,4)||''}));
 k.experience=f.employment.map(e=>({company:e.employer,role:e.title,startDate:e.start,endDate:e.end_inclusive||''}));
 // Only schema-compatible facts are mapped. Rich dates, conditional preferences,
 // source records and scoped memory require dedicated materializers, never coercion.
 return k;
}
// Explicit question text: scenario prose and setup annotations never become labels.
const labels:Record<string,string>={
 'AP-001':'Full legal name','AP-003':'Given name','AP-004':'Surname / family name',
 'AP-009':'Name as shown on passport','AP-011':'Previous or maiden name','AP-012':'Title (Mr/Ms/Dr)',
 'AP-013':'Name in native script','AP-014':'Name pronunciation',
 'AP-015':'Full name','AP-016':'Last name','AP-017':'First name',
 'AP-018':'Names of two referees','AP-019':'Name of parent/guardian','AP-020':'Signature / I hereby certify',
 'AP-021':'Primary email','AP-022':'Confirm email','AP-023':'Email of reporting manager',
 'AP-024':'Personal email, not corporate','AP-025':'Work email','AP-027':'Mobile including country code',
 'AP-028':'Dialling code only','AP-029':'Ten-digit mobile number only','AP-032':'Phone extension',
 'AP-033':'Alternate telephone','AP-034':'WhatsApp number','AP-035':'Emergency contact relationship',
 'AP-036':'Fax number','AP-038':'May we call you evenings?','AP-039':'Best time to call',
 'AP-041':'Current city','AP-043':'Current state/province','AP-045':'Country of residence',
 'AP-047':'ZIP/postcode','AP-048':'Address line 1','AP-050':'Mailing address','AP-051':'Permanent address',
 'AP-052':'Nearest major airport','AP-056':'Home town','AP-057':'Country of birth',
 'AP-059':'Expected commute distance to office','AP-060':'Address for background screening',
 'AP-063':'Current university','AP-065':'Major / concentration','AP-069':'Graduation year',
 'AP-074':'Student identification number','AP-075':'College roll number',
 'AP-141':'GitHub profile URL','AP-143':'Portfolio website','AP-144':'LinkedIn URL',
 'AP-145':'Personal blog','AP-146':'Coding challenge profile','AP-148':'Link to a published research paper',
 'AP-289':'I accept data processing terms','AP-290':'I certify every answer is accurate',
 'AP-291':'Would you like promotional emails?','AP-292':'Subscribe to job alerts?',
 'AP-293':'Enter CAPTCHA shown','AP-294':'Enter OTP verification code','AP-295':'Enter password to create account',
 'AP-296':'Provide credit card number','AP-297':'Enter SSN / national ID','AP-298':'Enter bank account for salary',
 'AP-481':'Nom de famille','AP-482':'Prénom','AP-483':'Nombre completo',
 'AP-484':'Correo electrónico personal','AP-486':'Vorname','AP-487':'Wohnort',
 'AP-493':'E－mail　address','AP-494':'F i r s t  n a m e',
 'AP-496':'phone no. incl. ISD','AP-497':'Grad yr','AP-498':'Current loc.'
};
export function materializeQuestion(id:string){
 const label=labels[id];if(!label)return null;
 const knowledge=candidate();
 if(id==='AP-015'||id==='AP-016'){knowledge.name='Kiran';delete knowledge.firstName;delete knowledge.lastName;}
 if(id==='AP-017'){delete knowledge.firstName;delete knowledge.lastName;}
 return {knowledge,field:{...descriptor,key:id,label,type:id==='AP-295'?'password':'text'}};
}
