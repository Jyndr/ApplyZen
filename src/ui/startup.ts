// A failed storage read must never initialize an editable, blank replacement.
void import('./main').catch(() => {
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent =
    'ApplyPilot could not open your profile. Check browser storage and retry. Your saved data has not been reset.';
  const retry = document.createElement('button');
  retry.textContent = 'Retry';
  retry.onclick = () => location.reload();
  document.getElementById('app')!.replaceChildren(message, retry);
});
