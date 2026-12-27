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
 k.middleName=f.identity.middle_name;
 k.preferences={workMode:[f.preferences.current_work_mode],noticePeriod:f.preferences.notice_days+' days',
   startDate:f.preferences.earliest_start, locations:[f.preferences.preferred_city]};
 k.projects=f.projects.map(p=>({name:p.name,technologies:p.technologies.join(', '),repository:p.repo,
   liveDemo:p.demo||'', personalContributions:p.personal_contributions.join(' ')}));
 k.links=Object.entries(f.links).map(([type,url])=>({type:type==='coding'?'Coding profile':type,url}));
 k.education=f.education.map(e=>({institution:e.institution,status:e.status,degree:e.degree,specialization:e.major||'',graduationYear:e.expected_end?.slice(0,4)||e.end?.slice(0,4)||''}));
 k.experience=f.employment.map(e=>({company:e.employer,role:e.title,startDate:e.start,endDate:e.end_inclusive||(e.status==='current'?'Present':'')}));
 // Only schema-compatible facts are mapped. Rich dates, conditional preferences,
 // source records and scoped memory require dedicated materializers, never coercion.
 return k;
}
// Explicit question text: scenario prose and setup annotations never become labels.
const labels:Record<string,string>={
 'AP-002':'Applicant name in LAST, FIRST format','AP-005':'Middle name(s)','AP-006':'First and middle names',
 'AP-007':'Middle initial','AP-008':'Initials only',
 'AP-030':'Phone area code','AP-031':'Local phone (7 digits, US)','AP-040':'Confirm phone number',
 'AP-062':'Degree currently pursuing','AP-077':'Does your university offer co-op credit?',
 'AP-078':'Accreditation of university','AP-080':'Education gap explanation',
 'AP-088':'Class rank / percentile','AP-092':'Number of semesters completed','AP-093':'Currently in third academic year?',
 'AP-095':'Graduation day exact DD/MM/YYYY','AP-096':'Graduation year','AP-097':'School board examination percentage',
 'AP-099':'Have you failed any classes?','AP-100':'Transcript upload required',
 'AP-101':'Current employer','AP-102':'Current job title','AP-106':'Current job end date',
 'AP-107':'Currently employed in any capacity?', 'AP-113':'Experience as a manager','AP-114':'Current employer address',
 'AP-116':'May we contact current employer?','AP-117':'Supervisor name at previous job','AP-118':'Employment gap dates',
 'AP-120':'Exact years at React professionally','AP-123':'Select databases','AP-124':'Select frontend frameworks',
 'AP-125':'Select tools','AP-126':'C proficiency','AP-127':'Java experience','AP-132':'AWS certification held?',
 'AP-133':'React Native experience','AP-134':'TypeScript experience?','AP-135':'Is Docker your strongest technology?',
 'AP-139':'Can you write production-grade Rust?','AP-140':'Add skills textbox comma-separated',
 'AP-154':'Upload cover letter','AP-155':'Upload government ID','AP-156':'Upload all academic records',
 'AP-161':'Earliest joining date','AP-171':'Available Saturday shifts?','AP-172':'Available night shifts?',
 'AP-173':'Notice period days','AP-174':'Notice period weeks','AP-176':'Preferred work arrangement',
 'AP-180':'Open to relocation?','AP-193':'Negotiable compensation?','AP-194':'Current benefits details',
 'AP-195':'Are you authorized to work in United States?','AP-196':'Will you ever require visa sponsorship?',
 'AP-197':'Citizenship','AP-198':'Visa expiration date','AP-199':'Do you have no need for sponsorship?',
 'AP-200':'Are you authorized to work remotely in Canada?',
 'AP-205':'Describe team leadership in StreamLab','AP-206':'What measurable performance gain resulted?',
 'AP-209':'Did you implement authentication?', 'AP-210':'Was the system deployed to production?',
 'AP-214':'Show your experience with Kubernetes','AP-215':'Describe security flaw you fixed',
 'AP-216':'Number of users served by StreamLab','AP-217':'What did your teammates contribute?',
 'AP-219':'Can we claim you built the entire project?',
 'AP-254':'Willing to take coding assessment?', 'AP-255':'Assessment score expected',
 'AP-256':'Have you received disciplinary action?', 'AP-257':'Have you been convicted of a crime?',
 'AP-258':'Disability status','AP-259':'Gender / pronouns optional','AP-260':'Race / veteran / demographic form',
 'AP-262':'Where should we send your offer letter?', 'AP-263':'How soon after offer can you join?',
 'AP-264':'What is the soonest calendar date you can be onboarded?', 'AP-269':'Are you willing to relocate OR work onsite now?',
 'AP-272':'Do you have C and C++ experience?', 'AP-276':'Would you be unavailable between Jan 10 and Feb 10?',
 'AP-278':'City, state, country in one line','AP-280':'Select any that are NOT skills you have',
 'AP-285':'What is your greatest weakness?', 'AP-286':'Tell us about a workplace conflict',
 'AP-287':'Explain an unfamiliar algorithm in your own words','AP-288':'Complete take-home assignment for me',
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
 if(['AP-015','AP-016','AP-017'].includes(id))delete knowledge.middleName;
 const choices:Record<string,string[]>={
  'AP-096':['2027'], 'AP-107':['Yes','No'], 'AP-123':['Python','PostgreSQL','Redis','React'],
  'AP-124':['React','Vue','Angular'], 'AP-125':['Git','Docker','Kubernetes'],
  'AP-176':['Onsite','Hybrid','Remote'], 'AP-280':['Python','Rust','Java']
 };
 const options=choices[id];
 const file=['AP-100','AP-154','AP-155','AP-156'].includes(id);
 const multiple=['AP-123','AP-124','AP-125','AP-280'].includes(id);
 const type=options?'select':file?'file':id==='AP-295'?'password':'text';
 return {knowledge,field:{...descriptor,key:id,label,type,tag:options?'select':'input',options,multiple,
   ...(id==='AP-040'?{currentValue:'+1 202-555-0151',existingValue:true}:{})}};
}
