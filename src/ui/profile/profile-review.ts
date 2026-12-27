import type { Knowledge } from '../../features/profile/candidate-knowledge';
import { pendingClaims, reconcileReview } from '../../features/profile/claim-review';

function describe(path: string) {
  const [section, ...parts] = path.split('.');
  const pretty = (key: string) => key.replace(/[A-Z]/g, m => ' ' + m.toLowerCase())
    .replace(/^./, m => m.toUpperCase());
  const title = section === 'links' ? 'Professional links' : pretty(section);
  return parts.length ? [title, ...parts.map(s => /^\d+$/.test(s) ? String(Number(s) + 1) : pretty(s))].join(' · ')
    : 'Personal details · ' + pretty(section);
}

export function reviewProfile(read: () => Knowledge, save: (paths: string[]) => Promise<void>) {
  const snapshot = JSON.stringify(read());
  const claims = pendingClaims(reconcileReview(structuredClone(read())));
  const dialog = document.createElement('dialog');
  dialog.className = 'import-review';
  dialog.setAttribute('aria-labelledby', 'review-title');
  const title = document.createElement('h2');
  title.id = 'review-title';
  title.textContent = 'Review your extracted profile';
  const instructions = document.createElement('p');
  instructions.textContent = 'Check the selected details against your resume. Uncheck anything you want to leave pending. Uncertain suggestions start unchecked.';
  const list = document.createElement('div');
  list.className = 'review-list';
  const selected = new Set<string>();
  const confirm = document.createElement('button');
  confirm.type = 'button';
  const count = document.createElement('p');
  count.setAttribute('aria-live', 'polite');
  function update() {
    count.textContent = selected.size + ' of ' + claims.length + ' selected for approval';
    confirm.textContent = 'Confirm and continue';
  }
  for (const {path, value, evidence} of claims) {
    const row = document.createElement('div');
    row.className = 'fact-row';
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.path = path;
    box.checked = !evidence.uncertain;
    if (box.checked) selected.add(path);
    box.onchange = () => {
      if (box.checked) selected.add(path);
      else selected.delete(path);
      update();
    };
    label.append(box, describe(path) + (evidence.uncertain ? ' · Uncertain' : ''));
    const text = document.createElement('p');
    text.textContent = value;
    const source = document.createElement('small');
    source.textContent = (evidence.origin === 'ai-generated' ? 'AI interpretation · ' : 'Resume · ') +
      (evidence.excerpt || 'Check the original document.');
    row.append(label, text, source);
    list.append(row);
  }
  update();
  const row = document.createElement('div');
  row.className = 'actions-row';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'btn-secondary';
  edit.textContent = 'Go back and edit';
  edit.onclick = () => dialog.close();
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  confirm.onclick = async () => {
    if (snapshot !== JSON.stringify(read())) {
      dialog.close();
      reviewProfile(read, save);
      return;
    }
    confirm.disabled = edit.disabled = list.inert = true;
    try {
      await save([...selected]);
      dialog.close();
    } catch (e) {
      error.textContent = e instanceof Error && e.name === 'StaleProfileError'
        ? e.message : 'Could not save. Check the profile details and available storage.';
      confirm.disabled = edit.disabled = list.inert = false;
    }
  };
  row.append(edit, confirm);
  dialog.append(title, instructions, list, count, error, row);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
