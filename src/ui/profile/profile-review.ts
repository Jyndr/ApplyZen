import type { Knowledge } from '../../features/profile/candidate-knowledge';

const label = (path: string) =>
  path
    .replace(/\.(\d+)/g, (_, i) => ' ' + (Number(i) + 1))
    .replaceAll('.', ' · ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (s) => s.toUpperCase());
function describe(value: unknown): string {
  if (!value) return '';
  if (typeof value !== 'object') return String(value);
  return Object.entries(value)
    .map(([key, part]) => {
      const text = describe(part);
      return text && (/^\d+$/.test(key) ? text : label(key) + ' — ' + text);
    })
    .filter(Boolean)
    .join(' · ');
}
export function pendingClaims(profile: Knowledge) {
  return Object.entries(profile.provenance).filter(
    ([, e]) => e.origin === 'resume-extracted' || e.origin === 'ai-generated'
  );
}

// Build from the current editable draft, including fields in closed sections.
export function reviewProfile(read: () => Knowledge, save: (paths: string[]) => Promise<void>) {
  const profile = structuredClone(read());
  const dialog = document.createElement('dialog');
  dialog.className = 'import-review';
  dialog.setAttribute('aria-labelledby', 'review-title');
  const title = document.createElement('h2');
  title.id = 'review-title';
  title.textContent = 'Confirm your profile';
  const instructions = document.createElement('p');
  instructions.textContent =
    'Check each section. Confirm only accurate facts, including your personal contributions. Unchecked imports stay unverified.';
  dialog.append(title, instructions);
  const choices = new Map<string, HTMLInputElement>();
  const claims = new Map(pendingClaims(profile));
  const seen = new Set<string>();
  function fact(container: HTMLElement, path: string, value: unknown) {
    const text = describe(value);
    if (!text) return;
    const evidence = claims.get(path);
    const row = document.createElement('div');
    row.className = 'fact-row';
    const heading = document.createElement('strong');
    heading.textContent = label(path);
    const content = document.createElement('p');
    content.textContent = text;
    row.append(heading, content);
    if (evidence) {
      seen.add(path);
      const choice = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = evidence.origin === 'resume-extracted';
      choice.append(check, check.checked ? 'Approve resume detail' : 'Approve AI suggestion');
      choices.set(path, check);
      row.append(choice);
      if (evidence.excerpt) {
        const source = document.createElement('small');
        source.textContent = 'Source excerpt — ' + evidence.excerpt;
        row.append(source);
      }
    }
    container.append(row);
  }
  const sections = [
    ['Personal details', 'name', 'firstName', 'lastName', 'email', 'phone', 'location'],
    ['Education', 'education'],
    ['Experience', 'experience'],
    ['Skills', 'skills'],
    ['Projects', 'projects'],
    ['Achievements', 'achievements'],
    ['Professional links', 'links'],
    ['Preferences', 'preferences'],
    ['Previous notes', 'legacy']
  ] as const;
  for (const [heading, ...keys] of sections) {
    const group = document.createElement('section');
    const h = document.createElement('h3');
    h.textContent = heading;
    group.append(h);
    for (const key of keys) {
      const value = profile[key];
      if (Array.isArray(value) && !claims.has(key)) value.forEach((v, i) => fact(group, key + '.' + i, v));
      else fact(group, key, value);
      for (const path of claims.keys()) {
        if (!path.startsWith(key + '.') || seen.has(path)) continue;
        const part = path
          .split('.')
          .reduce<unknown>(
            (v, k) => (typeof v === 'object' && v && Object.hasOwn(v, k) ? Reflect.get(v, k) : undefined),
            profile
          );
        fact(group, path, part);
      }
    }
    if (group.childElementCount > 1) dialog.append(group);
  }
  const row = document.createElement('div');
  row.className = 'actions-row';
  const edit = document.createElement('button');
  edit.className = 'btn-secondary';
  edit.textContent = 'Back to edit';
  edit.onclick = () => dialog.close();
  const confirm = document.createElement('button');
  confirm.textContent = 'Confirm displayed facts and save';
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
      await save([...choices].filter(([, box]) => box.checked).map(([path]) => path));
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
