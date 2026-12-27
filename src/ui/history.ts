import { listHistory, listSessions } from '../features/application/application-session';

import { $ } from './elements';
export async function renderHistory() {
  const list = $('advanced-memory-list');
  const histList = $('advanced-history-list');

  const all = await (await import('../storage/answer-repository')).approvedAnswers();
  const entries = Object.entries(all);
  list.replaceChildren();
  if (!entries.length) {
    const p = document.createElement('p');
    p.className = 'helper-text';
    p.textContent = 'No saved custom answers yet.';
    list.append(p);
  } else {
    for (const [key, ans] of entries) {
      const row = document.createElement('div');
      row.className = 'memory-row';
      const info = document.createElement('div');
      const q = document.createElement('strong');
      q.textContent = ans.question;
      const meta = document.createElement('span');
      meta.className = 'helper-text';
      const scope = ans.memory?.reuseScope || 'application';
      meta.textContent = `${ans.value.slice(0, 80)}${ans.value.length > 80 ? '…' : ''} · ${scope}${ans.memory?.expiresAt ? ' · review ' + ans.memory.expiresAt.slice(0, 10) : ''}`;
      info.append(q, meta);
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'btn-ghost btn-sm';
      rm.textContent = 'Remove';
      rm.onclick = async () => {
        await navigator.locks.request('applyzen-approved-answers', async () => {
          const next = (await chrome.storage.local.get('approvedAnswers')).approvedAnswers as Record<string, unknown>;
          if (!next || JSON.stringify(next[key]) !== JSON.stringify(ans)) return;
          delete next[key];
          await chrome.storage.local.set({ approvedAnswers: next });
        });
        void renderHistory();
      };
      row.append(info, rm);
      list.append(row);
    }
  }
  const [hist, sessions] = await Promise.all([listHistory(), listSessions()]);
  const sessionList = $('application-session-list');
  sessionList.replaceChildren();
  if (!sessions.length) {
    const empty = document.createElement('p');
    empty.className = 'helper-text';
    empty.textContent = 'No application sessions yet.';
    sessionList.append(empty);
  }
  for (const session of sessions.slice(0, 25)) {
    const item = document.createElement('details');
    item.className = 'settings-memory';
    const summary = document.createElement('summary');
    summary.textContent = `${session.role || session.title || 'Application'}${session.company ? ' · ' + session.company : ''} · ${session.pages.length} page${session.pages.length === 1 ? '' : 's'} · ${session.submissionState}`;
    item.append(summary);
    for (const page of session.pages) {
      const heading = document.createElement('h3');
      heading.textContent = `Page ${session.pages.indexOf(page) + 1} · ${page.questions.length} questions · ${page.aiAttempts} AI attempt${page.aiAttempts === 1 ? '' : 's'}`;
      item.append(heading);
      for (const question of page.questions) {
        const row = document.createElement('p');
        row.className = 'helper-text';
        row.textContent = `${question.text} · ${question.status}${question.fillAccepted ? ' · filled' : question.validationFailure ? ' · ' + question.validationFailure : ''}`;
        item.append(row);
      }
    }
    sessionList.append(item);
  }
  histList.replaceChildren();
  if (!hist.length) {
    const p = document.createElement('p');
    p.className = 'helper-text';
    p.textContent = 'No verified submitted applications yet.';
    histList.append(p);
  } else {
    for (const h of hist.slice(0, 25)) {
      const row = document.createElement('div');
      row.className = 'memory-row';
      const info = document.createElement('div');
      const t = document.createElement('strong');
      t.textContent = h.title + (h.company ? ' · ' + h.company : '');
      const m = document.createElement('span');
      m.className = 'helper-text';
      m.textContent = `${new Date(h.submittedAt).toLocaleDateString()}${h.referenceNumber ? ' · Ref ' + h.referenceNumber : ''}`;
      info.append(t, m);
      row.append(info);
      histList.append(row);
    }
  }
}
