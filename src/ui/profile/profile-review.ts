import type { Knowledge } from '../../features/profile/candidate-knowledge';

export function pendingClaims(profile: Knowledge) {
  return Object.entries(profile.provenance).filter(
    ([, e]) => e.origin === 'resume-extracted' || e.origin === 'ai-generated'
  );
}

/**
 * Compact profile confirmation dialog replacing the verbose per-item approval list.
 * General confirmation marks only `resume-extracted` facts as user-reviewed —
 * AI-inferred interpretations remain marked as inferred until individually reviewed
 * in profile management, where full source excerpts remain accessible.
 */
export function reviewProfile(read: () => Knowledge, save: (paths: string[]) => Promise<void>) {
  const profile = structuredClone(read());
  const dialog = document.createElement('dialog');
  dialog.className = 'import-review';
  dialog.setAttribute('aria-labelledby', 'review-title');

  const title = document.createElement('h2');
  title.id = 'review-title';
  title.textContent = 'Review your extracted profile';

  const instructions = document.createElement('p');
  instructions.textContent =
    "We've extracted information from your resume, including education, experience, skills, projects and professional links. Please make sure the information looks correct before continuing.";

  const summary = document.createElement('div');
  summary.className = 'review-summary-grid';

  const personalCount = [
    profile.name || (profile.firstName || profile.lastName ? `${profile.firstName} ${profile.lastName}` : ''),
    profile.email,
    profile.phone,
    profile.location.city || profile.location.country
  ].filter(Boolean).length;

  const categories: Array<[string, number]> = [
    ['Personal details', personalCount],
    ['Education', profile.education.length],
    ['Experience', profile.experience.length],
    ['Skills', profile.skills.length],
    ['Projects', profile.projects.length],
    ['Achievements', profile.achievements.length],
    ['Professional links', profile.links.length],
    ['Preferences', Object.values(profile.preferences).filter((v) => (Array.isArray(v) ? v.length > 0 : !!v)).length]
  ];
  for (const [name, count] of categories) {
    if (!count) continue;
    const chip = document.createElement('div');
    chip.className = 'review-summary-chip';
    const label = document.createElement('span');
    label.textContent = name;
    const num = document.createElement('strong');
    num.textContent = String(count);
    chip.append(label, num);
    summary.append(chip);
  }

  dialog.append(title, instructions);
  if (summary.childElementCount) dialog.append(summary);

  const claims = pendingClaims(profile);
  const resumeExtractedPaths = claims
    .filter(([, e]) => e.origin === 'resume-extracted')
    .map(([path]) => path);
  const aiInferredCount = claims.filter(([, e]) => e.origin === 'ai-generated').length;

  const note = document.createElement('p');
  note.className = 'helper-text';
  note.textContent = aiInferredCount
    ? `Detailed excerpts stay available in your profile anytime. ${aiInferredCount} AI-inferred suggestion${aiInferredCount === 1 ? '' : 's'} remain marked as inferred until individually verified.`
    : 'Detailed source excerpts and individual provenance stay available in your profile anytime.';
  dialog.append(note);

  const row = document.createElement('div');
  row.className = 'actions-row';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'btn-secondary';
  edit.textContent = 'Go back and edit';
  edit.onclick = () => dialog.close();
  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.textContent = 'Confirm and continue';
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  confirm.onclick = async () => {
    if (JSON.stringify(profile) !== JSON.stringify(read())) {
      dialog.close();
      reviewProfile(read, save);
      return;
    }
    confirm.disabled = edit.disabled = true;
    try {
      // Only confirm resume-extracted facts; never silently promote AI inferences to verified facts.
      await save(resumeExtractedPaths);
      dialog.close();
    } catch {
      error.textContent = 'Could not save. Check the profile details and available storage.';
      confirm.disabled = edit.disabled = false;
    }
  };
  row.append(edit, confirm);
  dialog.append(error, row);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
