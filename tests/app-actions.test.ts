import { describe, expect, it } from 'vitest';
import { pickPrimaryAndBackActions } from '../src/app-actions';
import type { ApplicationAction } from '../src/universal-schema';

function makeAction(overrides: Partial<ApplicationAction>): ApplicationAction {
  return {
    id: overrides.id || 'doc:a',
    key: overrides.key || 'k1',
    label: overrides.label || 'Action',
    category: overrides.category || 'ambiguous',
    regionId: 'region-form-0',
    frameId: 0,
    documentId: 'doc',
    enabled: overrides.enabled ?? true,
    evidence: overrides.evidence || [],
    isFinalSubmission: overrides.category === 'submit',
    isNavigation: ['next', 'continue', 'review', 'back'].includes(overrides.category || '')
  };
}

describe('pickPrimaryAndBackActions', () => {
  it('prioritizes step progression (continue/next/review) over final submission', () => {
    const actions = [
      makeAction({ key: 'back', label: 'Previous', category: 'back' }),
      makeAction({ key: 'sub', label: 'Submit Application', category: 'submit' }),
      makeAction({ key: 'cont', label: 'Save and Continue', category: 'continue' })
    ];
    const picked = pickPrimaryAndBackActions(actions);
    expect(picked.back?.key).toBe('back');
    expect(picked.primary?.key).toBe('cont');
    expect(picked.primary?.isFinalSubmission).toBe(false);
  });

  it('prefers enabled action over disabled action in same category', () => {
    const actions = [
      makeAction({ key: 'n1', label: 'Next', category: 'next', enabled: false }),
      makeAction({ key: 'n2', label: 'Next Step', category: 'next', enabled: true })
    ];
    const picked = pickPrimaryAndBackActions(actions);
    expect(picked.primary?.key).toBe('n2');
  });

  it('never picks ambiguous or save-only actions as primary action', () => {
    const actions = [
      makeAction({ key: 'ok', label: 'OK', category: 'ambiguous' }),
      makeAction({ key: 'save', label: 'Save Draft', category: 'save' })
    ];
    const picked = pickPrimaryAndBackActions(actions);
    expect(picked.primary).toBeUndefined();
    expect(picked.back).toBeUndefined();
  });

  it('picks final submit when no forward step exists', () => {
    const actions = [
      makeAction({ key: 'back', label: 'Back', category: 'back' }),
      makeAction({ key: 'sub', label: 'Submit Application', category: 'submit' })
    ];
    const picked = pickPrimaryAndBackActions(actions);
    expect(picked.primary?.key).toBe('sub');
    expect(picked.primary?.isFinalSubmission).toBe(true);
    expect(picked.back?.key).toBe('back');
  });
});
