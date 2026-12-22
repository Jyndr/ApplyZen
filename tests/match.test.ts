import { describe, it, expect } from 'vitest';
import { classifyField, type RawFieldDescriptor } from '../src/fields';
import { blankKnowledge } from '../src/knowledge';
import { buildFillPlan } from '../src/match';

const base: RawFieldDescriptor = {
  key: 'k',
  tag: 'input',
  type: 'text',
  label: '',
  labelSource: 'wrapping-label',
  name: '',
  id: '',
  autocomplete: '',
  placeholder: '',
  required: false,
  existingValue: false,
  isCustomWidget: false,
  formIndex: 0
};

describe('Phase 3 deterministic fill planning', () => {
  it('matches known profile fields, options, checkboxes, radios, and resume without exposing ignored fields', () => {
    const k = blankKnowledge();
    k.name = 'Jordan Sample';
    k.email = 'jordan@example.test';
    k.phone = '+1 555 010 9999';
    k.links = [
      { type: 'LinkedIn', url: 'https://linkedin.com/in/jordan' },
      { type: 'GitHub', url: 'https://github.com/jordan' },
      { type: 'Portfolio / other', url: 'https://jordan.example.test' }
    ];
    k.preferences = {
      workMode: ['On-site'],
      relocation: 'Yes',
      noticePeriod: 'Immediate'
    };

    const fields = [
      classifyField({ ...base, key: 'name', label: 'Full name', autocomplete: 'name' }),
      classifyField({ ...base, key: 'email', label: 'E-mail', type: 'email' }),
      classifyField({ ...base, key: 'phone', label: 'Phone number', type: 'tel', existingValue: true }),
      classifyField({ ...base, key: 'loc', tag: 'select', type: 'select', label: 'Location', options: ['Remote', 'On site'] }),
      classifyField({ ...base, key: 'reloc', type: 'checkbox', label: 'Willing to relocate' }),
      classifyField({ ...base, key: 'avail', type: 'radio', label: 'availability', options: ['Immediately', 'Later'] }),
      classifyField({ ...base, key: 'resume', type: 'file', label: 'Resume' }),
      classifyField({ ...base, key: 'custom', tag: 'div', type: 'div', role: 'combobox', label: 'Custom selector', isCustomWidget: true }),
      classifyField({ ...base, key: 'code', label: 'Ambiguous: code' }),
      classifyField({ ...base, key: 'pw', type: 'password', label: 'Account password' })
    ];

    const plan = buildFillPlan(fields, k, { resumeDocId: 'doc-1', resumeName: 'resume.pdf' });
    const byKey = (key: string) => plan.find(p => p.key === key);

    expect(byKey('pw')).toBeUndefined();
    expect(byKey('name')?.status).toBe('ready');
    expect(byKey('name')?.value).toBe('Jordan Sample');
    expect(byKey('email')?.status).toBe('ready');
    expect(byKey('phone')?.status).toBe('existing');
    expect(byKey('phone')?.selected).toBe(false);
    expect(byKey('loc')?.matchedOption).toBe('On site');
    expect(byKey('reloc')?.value).toBe('true');
    expect(byKey('avail')?.matchedOption).toBe('Immediately');
    expect(byKey('resume')?.isFile).toBe(true);
    expect(byKey('resume')?.displayValue).toBe('resume.pdf');
    expect(byKey('custom')?.status).toBe('manual');
    expect(byKey('code')?.status).toBe('manual');
  });

  it('splits first and last names only when full name has multiple words', () => {
    const k = blankKnowledge();
    k.name = 'Ada Lovelace Byron';
    const fields = [
      classifyField({ ...base, key: 'first', label: 'First name', autocomplete: 'given-name' }),
      classifyField({ ...base, key: 'last', label: 'Last name', autocomplete: 'family-name' })
    ];
    const plan = buildFillPlan(fields, k);
    expect(plan[0].value).toBe('Ada');
    expect(plan[1].value).toBe('Lovelace Byron');

    k.name = 'Mononym';
    const single = buildFillPlan(fields, k);
    expect(single[0].status).toBe('missing');
    expect(single[1].status).toBe('missing');
  });

  it('never guesses a certificate URL as a portfolio link', () => {
    const k = blankKnowledge();
    k.links = [{ type: 'Certificate', url: 'https://certificate.example.test/c/123' }];
    const [item] = buildFillPlan([classifyField({ ...base, key: 'p', label: 'Portfolio', type: 'url' })], k);
    expect(item.status).toBe('missing');
  });
});

it('matches city/state options and distinguishes saved-but-unmatched options',()=>{const k=blankKnowledge();k.location.city='Jabalpur';k.location.state='Madhya Pradesh';const fields=[classifyField({...base,label:'Current city',type:'select',tag:'select',options:['Choose','Jabalpur']}),classifyField({...base,key:'state',label:'State',type:'select',tag:'select',options:['MP']})];const p=buildFillPlan(fields,k);expect(p[0].status).toBe('ready');expect(p[0].matchedOption).toBe('Jabalpur');expect(p[1].status).toBe('manual');expect(p[1].value).toBe('Madhya Pradesh');});
it('never silently picks an education record or unreviewed skill',()=>{const k=blankKnowledge();k.education=[{institution:'A'},{institution:'B'}];k.skills=['Python'];k.provenance['skills.0']={origin:'resume-extracted'};const p=buildFillPlan([classifyField({...base,label:'University'}),classifyField({...base,label:'Skills',key:'skills'})],k);expect(p.every(i=>i.status==='manual')).toBe(true);expect(p[1].note).toContain('review');});
it('retains copy fallback for custom controls and rejects option substring guessing',()=>{const k=blankKnowledge();k.location.country='India';const p=buildFillPlan([classifyField({...base,label:'Country',tag:'div',role:'combobox',isCustomWidget:true}),classifyField({...base,label:'Country',type:'select',options:['Indian Ocean Territory']})],k);expect(p[0].value).toBe('India');expect(p[0].status).toBe('manual');expect(p[1].status).toBe('manual');});
it('recognizes camelCase contact names and new education/history aliases',()=>{expect(classifyField({...base,label:'',name:'mobileNumber',labelSource:'none'}).canonical).toBe('phone');expect(classifyField({...base,label:'Where are you based?'}).canonical).toBe('location');expect(classifyField({...base,label:'Field of study'}).canonical).toBe('specialization');});
it('does not block an approved portfolio because an unrelated certificate is unreviewed',()=>{const k=blankKnowledge();k.links=[{type:'Portfolio',url:'https://portfolio.example.test'},{type:'Certificate',url:'https://cert.example.test'}];k.provenance['links.0']={origin:'user-reviewed'};k.provenance['links.1']={origin:'resume-extracted'};expect(buildFillPlan([classifyField({...base,label:'Portfolio'})],k)[0].status).toBe('ready');});
it('keeps extracted portfolio URL prefilled when unreviewed instead of returning blank',()=>{const k=blankKnowledge();k.links=[{type:'Portfolio / other',url:'https://portfolio.example.test'}];k.provenance['links.0']={origin:'resume-extracted'};const [item]=buildFillPlan([classifyField({...base,label:'Portfolio',type:'url'})],k);expect(item.status).toBe('manual');expect(item.value).toBe('https://portfolio.example.test');expect(item.note).toContain('confirm');});
