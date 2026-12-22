/** Author-defined semantic requests. None of these labels are read from production rules.
 * Each row is a distinct requested fact, constraint, decision or narrative.
 * This catalogue is development data, not a held-out evaluation set.
 */
export const intentGroups: Record<string,string[]> = {
 identity:['legal full name','preferred name','given name','family name','middle name','former legal name','name pronunciation','name in local script','name on academic records','name suffix'],
 contact:['personal email address','alternate email address','mobile phone number','phone country calling code','phone extension','home telephone number','emergency contact phone number','reference email address','manager email address','preferred contact channel'],
 location:['current city','current state','current country','current postal code','street address','permanent address','preferred work location','mailing address','time zone','distance from the office'],
 education:['highest degree','undergraduate institution','postgraduate institution','field of study','graduation year','admission year','current enrollment status','expected graduation date','cumulative grade point average','grading scale'],
 academic:['active backlogs','completed credits','required internship credits','thesis title','thesis supervisor','academic honors','relevant coursework','class rank','exchange study institution','professional accreditation'],
 employment:['current employer','current job title','previous employer','employment start date','employment end date','employment type','reason for leaving','current responsibilities','manager name','employment reference permission'],
 duration:['total employment months excluding overlaps','total full-time experience years','total internship months','years of Python experience','years of Java experience','months managing people','years of industry experience','time since graduation','longest employment gap','combined overlapping contract duration'],
 skills:['programming languages','database technologies','cloud platforms','spoken languages','English proficiency','Python proficiency','typing speed','leadership proficiency','frameworks used professionally','tools used only in coursework'],
 project:['most recent project title','project repository URL','project live demo URL','project team size','personal project contributions','project architecture','project challenges','project measured impact','project duration','project collaborators'],
 achievement:['most recent award','award issuing organization','award date','certification name','certification expiry date','certification verification link','hackathon rank','competition participant count','publication title','patent ownership'],
 links:['GitHub profile URL','LinkedIn profile URL','portfolio URL','coding profile URL','personal blog URL','research profile URL','design portfolio URL','GitHub experience description','professional association profile URL','video introduction URL'],
 availability:['earliest start date','notice period','last working date','available interview dates','weekly internship hours','internship end date','available weekdays','available working hours','exam blackout dates','availability after notice and relocation'],
 compensation:['current annual base salary','expected annual base salary','current total compensation','expected monthly salary','expected hourly rate','expected internship stipend','compensation currency','minimum acceptable salary','annual equivalent of monthly expectation','hourly equivalent of annual expectation'],
 preferences:['preferred employment type','preferred work mode','preferred shift','willingness to travel','maximum travel percentage','willingness to relocate','current relocation status','willingness to work weekends','preferred contract duration','preferred team size'],
 legal:['authorization to work in the job country','need for visa sponsorship','citizenship','visa expiry date','work permit type','minimum legal working age confirmation','noncompete obligations','conflict of interest declaration','export control eligibility','professional license status'],
 application:['position applied for','job requisition number','referral source','referrer name','previous application date','previous employment with this company','recruiter contact','motivation for this company','motivation for this role','additional information for the hiring team'],
 documents:['resume file','cover letter file','academic transcript file','work sample file','reference letter file','portfolio PDF file','language certificate file','degree certificate file','writing sample file','document language preference'],
 negative:['whether relocation is unacceptable','whether sponsorship is unnecessary','whether weekend work is impossible','whether any employment dates are unknown','whether current enrollment has ended','whether travel is prohibited','whether notice period can not be shortened','whether a degree has not yet been awarded','whether professional experience excludes internships','whether availability excludes examination weeks'],
 conditional:['relocation willingness if housing is provided','start date if an offer arrives next month','salary expectation if the role is part time','availability if examinations are postponed','travel willingness if expenses are covered','sponsorship need if remote work is allowed','weekly hours if enrolled full time','notice period if early release is approved','work location if the position becomes hybrid','contract acceptance if renewal is guaranteed'],
 compound:['current and preferred cities','degree and graduation year','employer and job title','salary amount and currency','start date and weekly availability','GitHub URL and personal contributions','authorization and sponsorship requirements','notice period and last working date','reference name and email','education and employment chronology']
};
const formulations=[
 (fact:string)=>`Please provide your ${fact}.`,
 (fact:string)=>`What is your ${fact}?`,
 (fact:string)=>`For this application, enter your ${fact}.`,
 (fact:string)=>`The hiring team requests your ${fact}.`,
 (fact:string)=>`Tell the recruiter your ${fact}.`,
 (fact:string)=>`We need to record your ${fact} before the interview.`,
 (fact:string)=>`Include your ${fact} in this application.`,
 (fact:string)=>`Which information should we record for your ${fact}?`,
 (fact:string)=>`Could you confirm your ${fact} for our records?`,
 (fact:string)=>`Supply the details of your ${fact} relevant to this vacancy.`
];
export const catalogue=Object.entries(intentGroups).flatMap(([group,facts])=>facts.map((fact,index)=>({id:`${group}-${index+1}`,group,fact,questions:formulations.map((formulate,variation)=>({id:`${group}-${index+1}-${variation+1}`,text:formulate(fact)}))})));
