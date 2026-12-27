import type { Knowledge } from '../../features/profile/candidate-knowledge';
import { canLearnClaim, pendingClaims, reconcileReview } from '../../features/profile/claim-review';

export function reviewProfile(read: () => Knowledge, save: (paths: string[]) => Promise<void>) {
  const snapshot = JSON.stringify(read());
  const claims = pendingClaims(reconcileReview(structuredClone(read())));
  const dialog = document.createElement('dialog');
  dialog.className = 'import-review';
  dialog.setAttribute('aria-labelledby', 'review-title');
  const title = document.createElement('h2');
  title.id = 'review-title';
  title.textContent = 'Have you reviewed your profile?';
  const instructions = document.createElement('p');
  instructions.textContent = 'ApplyZen will use this information to personalize future applications. You can edit it anytime.';
  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.textContent = 'Yes, learn my profile';
  const row = document.createElement('div');
  row.className = 'actions-row';
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'btn-secondary';
  edit.textContent = 'Review again';
  edit.onclick = () => dialog.close();
  const error = document.createElement('p');
  error.setAttribute('role', 'alert');
  confirm.onclick = async () => {
    if (snapshot !== JSON.stringify(read())) {
      dialog.close();
      reviewProfile(read, save);
      return;
    }
    confirm.disabled = edit.disabled = true;
    try {
      await save(claims.filter(canLearnClaim).map(claim => claim.path));
      dialog.close();
    } catch (e) {
      error.textContent = e instanceof Error && e.name === 'StaleProfileError'
        ? e.message : 'Could not save. Check the profile details and available storage.';
      confirm.disabled = edit.disabled = false;
    }
  };
  row.append(edit, confirm);
  dialog.append(title, instructions, error, row);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
