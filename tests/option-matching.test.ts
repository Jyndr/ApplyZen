import { describe, it, expect } from 'vitest';
import { buildFillPlan, matchOption, matchOptionWithOther } from '../src/match';
import { classifyField, type RawFieldDescriptor } from '../src/fields';
import { blankKnowledge } from '../src/knowledge';

describe('5-level deterministic option matching', () => {
  it('prefers exact -> normalized -> unambiguous semantic equivalent, never Other when a match exists', () => {
    const opts = ['Bachelor of Science', 'Master of Science', 'Other'];
    expect(matchOption(opts, ['Bachelor of Science'])).toBe('Bachelor of Science');
    expect(matchOption(opts, ['bachelor   of science!'])).toBe('Bachelor of Science');
    expect(matchOption(opts, ['B.S.'])).toBe('Bachelor of Science');
    expect(matchOptionWithOther(opts, ['B.S.'])).toEqual({ option: 'Bachelor of Science' });
    expect(matchOptionWithOther(opts, ['PhD'])).toEqual({ option: 'Other', otherText: 'PhD' });
  });

  it('handles work mode equivalents, boolean pairs and tech suffix normalization', () => {
    expect(matchOption(['Work from home', 'In office', 'Other'], ['Remote'])).toBe('Work from home');
    expect(matchOption(['Yes', 'No'], ['true'])).toBe('Yes');
    expect(matchOption(['React.js', 'Vue.js', 'Other'], ['React'])).toBe('React.js');
  });

  it('returns undefined when uncertain or ambiguous without guessing positionally', () => {
    expect(matchOption(['Option A', 'Option B'], ['Option C'])).toBeUndefined();
    expect(matchOption(['Bachelor of Science', 'B.S.'], ['BS'])).toBeUndefined();
    expect(matchOptionWithOther(['Option A', 'Option B'], ['Option C'])).toBeUndefined();
    expect(matchOptionWithOther(['Option A', 'Other (1)', 'Other (2)'], ['Option C'])).toBeUndefined();
  });

  it('matches only verified candidate skills inside multi-select option lists', () => {
    const k = blankKnowledge();
    k.skills = ['TypeScript', 'React', 'Rust'];
    k.provenance.skills = { origin: 'user-provided' };
    const raw: RawFieldDescriptor = {
      key: 'sk',
      tag: 'input',
      type: 'checkbox',
      label: 'Skills',
      labelSource: 'legend',
      name: '',
      id: '',
      autocomplete: '',
      placeholder: '',
      required: false,
      multiple: true,
      options: ['Python', 'React.js', 'Java', 'TypeScript'],
      existingValue: false,
      isCustomWidget: false,
      formIndex: 0
    };
    const plan = buildFillPlan([classifyField(raw)], k)[0];
    expect(plan.value).toBe('TypeScript, React.js');
    expect(plan.value).not.toContain('Rust');
  });
});
