import { $ } from '../elements';

const stages = {
  10: 'Resume received',
  30: 'Local text and link extraction',
  50: 'Preparing AI interpretation',
  70: 'AI interpretation in progress',
  90: 'Organizing candidate profile',
  100: 'Profile ready'
};

export function extractionProgress() {
  const controller = new AbortController();
  const { signal } = controller;
  const started = performance.now();
  const box = $('processing');
  const progress = box.querySelector('progress')!;
  const cancel = $<HTMLButtonElement>('cancel-extraction');
  const elapsed = () => {
    $('resume-elapsed').textContent = Math.floor((performance.now() - started) / 1000) + 's elapsed';
  };
  function stage(value: keyof typeof stages) {
    signal.throwIfAborted();
    progress.value = value;
    $('resume-stage').textContent = value + '% · ' + stages[value];
    elapsed();
  }
  stage(10);
  box.hidden = cancel.disabled = false;
  cancel.onclick = () => {
    cancel.disabled = true;
    $('resume-stage').textContent = 'Cancelling extraction…';
    controller.abort();
  };
  const timer = setInterval(elapsed, 1000);
  return {
    signal,
    stage,
    finish() {
      clearInterval(timer);
      cancel.onclick = null;
      box.hidden = true;
      if (progress.value === 100) {
        const receipt = document.createElement('p');
        receipt.className = 'helper-text';
        receipt.textContent = $('resume-stage').textContent + ' · ' + $('resume-elapsed').textContent;
        $('review').prepend(receipt);
      }
    }
  };
}
