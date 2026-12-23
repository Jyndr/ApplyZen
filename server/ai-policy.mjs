import {z} from 'zod';

const text=(max)=>z.string().min(1).max(max);
const limits=z.object({wordLimit:z.number().int().positive().max(2000).optional(),characterLimit:z.number().int().positive().max(10000).optional(),maxLength:z.number().int().positive().max(10000).optional(),minSelect:z.number().int().nonnegative().max(30).optional(),maxSelect:z.number().int().nonnegative().max(30).optional(),exactSelect:z.number().int().nonnegative().max(30).optional()}).strict();
const assistRequest=z.object({applicationIdentity:text(1000),applicationSession:z.string().max(1000),question:z.object({id:text(200),text:text(1000),options:z.array(text(200)).max(30),limits}).strict(),evidence:z.array(z.object({id:text(200),text:text(1600)}).strict()).max(5),previousAnswers:z.array(z.object({question:text(1000),value:text(800)}).strict()).max(2),jobRequirements:z.string().max(1500).optional()}).strict();
const resumeRequest=z.object({sourceId:text(200),text:text(10000)}).strict();
const interpretation=z.object({intent:text(300),requiredInformation:z.array(z.string().max(200)).max(8),jobDependent:z.boolean(),expectedFormat:z.string().max(100),constraints:z.array(z.string().max(200)).max(8)}).strict();
const assistOutput=z.object({questionId:text(200),interpretation,proposedAnswer:z.string().max(4000),supportingEvidenceIds:z.array(text(200)).max(12),unsupportedClaims:z.array(text(500)).max(12),uncertainClaims:z.array(text(500)).max(12),clarificationRequired:z.boolean()}).strict();
const resumeFact=z.object({path:text(100),value:text(1000),sourceExcerpt:text(500),uncertain:z.boolean()}).strict();
const resumeOutput=z.object({facts:z.array(resumeFact).max(60),warnings:z.array(z.string().max(300)).max(20)}).strict();
const sensitive=/\b(password|passcode|otp|verification code|captcha|social security|ssn|passport|credit card|cvv|bank account|routing number|date of birth|birthdate|gender|disability|race|ethnicity|veteran|medical|health|consent|agree to terms|signature|email|phone|mobile|address|postal code|zip code|first name|last name|full name|legal name|nationality|citizenship|salary|compensation|visa|sponsorship)\b/i;
const numbers=(s)=>new Set(s.match(/\b\d+(?:[.,]\d+)*%?\b/g)||[]);
const contentWords=(s)=>[...new Set((s.toLowerCase().match(/[a-z][a-z0-9+#-]{2,}/g)||[]).filter(w=>!['the','and','for','with','from','that','this','your','you','our','using','was','were','have','has','had','are','its','into','about','can'].includes(w)))];
const authorship=/\b(?:I|my)\s+(?:built|implemented|designed|led|managed|developed|created|shipped)\b/i;
const allowedRows={education:new Set(['institution','degree','specialization','startYear','graduationYear','grade']),experience:new Set(['company','role','employmentType','startDate','endDate','responsibilities']),projects:new Set(['name','description','technologies','repository','liveDemo']),achievements:new Set(['type','title','description','supportingLink'])};
const allowedLocation=new Set(['country','state','city','postalCode','street']);
function resumePathAllowed(path){if(['name','email','phone'].includes(path))return true;const parts=path.split('.');if(parts[0]==='location')return parts.length===2&&allowedLocation.has(parts[1]);if(parts[0]==='skills')return parts.length===2&&/^(?:[0-9]|1[0-9])$/.test(parts[1]);return parts.length===3&&!!allowedRows[parts[0]]&&/^(?:[0-9]|1[0-9])$/.test(parts[1])&&allowedRows[parts[0]].has(parts[2]);}
export function validateAssistRequest(raw){const data=assistRequest.parse(raw);if(JSON.stringify(data).length>15000)throw Error('Request too large');if(sensitive.test(data.question.text))throw Error('Sensitive question excluded');if(new Set(data.evidence.map(e=>e.id)).size!==data.evidence.length)throw Error('Duplicate evidence identifiers');return data;}
export function validateAssistBatchRequest(raw){
 const shape=z.object({applicationIdentity:text(1000),applicationSession:z.string().max(1000),requests:z.array(z.unknown()).min(1).max(30)}).strict().parse(raw);
 if(JSON.stringify(shape).length>150000)throw Error('Request too large');
 const requests=shape.requests.map(validateAssistRequest);
 if(requests.some(r=>r.applicationIdentity!==shape.applicationIdentity||r.applicationSession!==shape.applicationSession)||new Set(requests.map(r=>r.question.id)).size!==requests.length)throw Error('Batch context or question mismatch');
 return {...shape,requests};
}
export function validateResumeRequest(raw){const data=resumeRequest.parse(raw);if(JSON.stringify(data).length>15000)throw Error('Request too large');return data;}
export function validateAssistOutput(raw,request){
 const result=assistOutput.parse(raw);
 if(result.questionId!==request.question.id)throw Error('Question mismatch');
 if(result.unsupportedClaims.length||result.proposedAnswer.trim()&&result.uncertainClaims.length)throw Error('Unverified claim');
 const available=new Map(request.evidence.map(e=>[e.id,e.text]));
 if(result.supportingEvidenceIds.some(id=>!available.has(id)))throw Error('Unknown evidence identifier');
 const answer=result.proposedAnswer.trim();
 if(answer&&!result.supportingEvidenceIds.length)throw Error('Missing evidence');
 if(answer&&result.clarificationRequired||!answer&&!result.clarificationRequired)throw Error('Inconsistent clarification');
 const l=request.question.limits;
 if(l.characterLimit!==undefined&&answer.length>l.characterLimit||l.maxLength!==undefined&&answer.length>l.maxLength||l.wordLimit!==undefined&&answer.split(/\s+/).filter(Boolean).length>l.wordLimit)throw Error('Answer exceeds limit');
 const cited=request.evidence.filter(e=>result.supportingEvidenceIds.includes(e.id));
 if(answer&&request.question.options.length){
  const selected=answer.split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
  if(selected.some(s=>!request.question.options.includes(s)))throw Error('Unavailable option');
  if(selected.some(s=>!cited.some(e=>e.text.toLowerCase().includes(s.toLowerCase()))))throw Error('Option lacks evidence');
  if(l.exactSelect!==undefined&&selected.length!==l.exactSelect||l.minSelect!==undefined&&selected.length<l.minSelect||l.maxSelect!==undefined&&selected.length>l.maxSelect)throw Error('Selection limit');
 }
 const skillSelection=/\b(?:top\s+(?:\d+|one|two|three|four|five)|best|most relevant)\b.*\bskills?\b/i.test(request.question.text);
 if(skillSelection&&answer){
  const selected=answer.split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
  if(l.exactSelect!==undefined&&selected.length!==l.exactSelect)throw Error('Selection limit');
  if(selected.some(s=>!cited.some(e=>e.text.trim().toLowerCase()===s.toLowerCase())))throw Error('Unsupported skill');
 }
 const supportedNumbers=numbers([request.question.text,...cited.map(e=>e.text)].join(' '));
 if([...numbers(answer)].some(n=>!supportedNumbers.has(n)))throw Error('Unsupported number');
 if(answer&&!skillSelection){
  const words=contentWords(answer),supported=new Set(contentWords(cited.map(e=>e.text).join(' ')));
  if(words.length&&words.filter(w=>supported.has(w)).length<Math.min(2,words.length))throw Error('Answer lacks textual support');
  if(authorship.test(answer)&&!cited.some(e=>authorship.test(e.text)))throw Error('Personal authorship lacks evidence');
 }
 return {...result,proposedAnswer:answer};
}
export function validateAssistBatchOutput(raw,batch){
 const shape=z.object({results:z.array(z.unknown()).length(batch.requests.length)}).strict().parse(raw);
 const byId=new Map(batch.requests.map(r=>[r.question.id,r]));
 const seen=new Set();
 return {results:shape.results.map(value=>{
  const id=value&&typeof value==='object'?value.questionId:undefined;
  if(typeof id!=='string'||seen.has(id)||!byId.has(id))throw Error('Unexpected or duplicate batch question');
  seen.add(id);return validateAssistOutput(value,byId.get(id));
 })};
}
export function validateResumeOutput(raw,request){const result=resumeOutput.parse(raw);if(result.facts.some(f=>!resumePathAllowed(f.path)||!request.text.includes(f.sourceExcerpt)))throw Error('Unsupported resume fact or citation');if(result.facts.some(f=>[...numbers(f.value)].some(n=>!numbers(f.sourceExcerpt).has(n))))throw Error('Unsupported resume number');if(result.facts.some(f=>(['name','email','phone'].includes(f.path)||f.path.startsWith('skills.')||f.path.startsWith('location.'))&&!f.sourceExcerpt.toLowerCase().includes(f.value.toLowerCase())))throw Error('Unsupported resume value');return result;}
export function createQuotaLimiter({perMinute=6,perHour=30,perScopeHour=6}={}){
 const counts=new Map();
 return (scope,now=Date.now(),cost=1)=>{
  const minute=Math.floor(now/60000),hour=Math.floor(now/3600000);
  const keys=[`m:${minute}`,`h:${hour}`,`s:${hour}:${scope}`];
  const limits=[perMinute,perHour,perScopeHour];
  if(!Number.isInteger(cost)||cost<1||keys.some((key,i)=>(counts.get(key)||0)+cost>limits[i]))return false;
  keys.forEach(key=>counts.set(key,(counts.get(key)||0)+cost));
  if(counts.size>300)for(const key of counts.keys()){
   const [kind,bucket]=key.split(':');
   if(kind==='m'&&Number(bucket)<minute-1||kind!=='m'&&Number(bucket)<hour-1)counts.delete(key);
  }
  return true;
 };
}
