import { classifyLink } from '../../extraction/resume/resume-parser';
import { pending, pendingClaims, reconcileReview } from '../../features/profile/claim-review';
import { resolveNameParts } from '../../core/answers/candidate-identity';
import {
  achievementTypes,
  entryFields,
  type Entry,
  type Knowledge,
  type Section
} from '../../features/profile/candidate-knowledge';
import { safeLink } from '../../features/profile/candidate-model';
import { canonicalSkill, roles, skillSuggestions } from '../../features/profile/skill-catalog';
import { chips, field } from './form-fields';
const titles: Record<string, string> = {
  startYear: 'Start year',
  graduationYear: 'Graduation year',
  status: 'Enrollment status (in progress or completed)',
  grade: 'CGPA or equivalent',
  employmentType: 'Employment type',
  startDate: 'Start date',
  endDate: 'End date',
  liveDemo: 'Live demo',
  personalContributions: 'Personal contributions',
  supportingLink: 'Supporting link'
};
const linkTypes = [
  'GitHub',
  'Repository',
  'LinkedIn',
  'Coding profile',
  'Live demo',
  'Certificate',
  'Portfolio / other',
  'Other'
];
export function editor(parent: HTMLElement, knowledge: Knowledge, quick = false) {
  const k = structuredClone(knowledge);
  function mark(path: string, confirming = false) {
    const old = k.provenance[path];
    k.provenance[path] = { ...old, origin: old?.sourceId ? 'user-reviewed' : 'user-provided' };
    if (!confirming) delete k.provenance[path].otherSources;
  }
  // Editing one field must not approve the rest of an imported record.
  function markPart(path: string, row: Entry, part: string) {
    const old = k.provenance[path];
    if (old && ['resume-extracted', 'ai-generated'].includes(old.origin)) {
      for (const key of Object.keys(row)) if (row[key]) k.provenance[path + '.' + key] ??= { ...old };
    }
    mark(path + '.' + part);
    if (!Object.keys(row).some(key => row[key] && pending(k.provenance[path + '.' + key]))) mark(path);
  }
  function removeEvidence(section: string, index: number) {
    const prefix = section + '.';
    const next = { ...k.provenance };
    for (const key of Object.keys(next)) if (key.startsWith(prefix)) delete next[key];
    for (const [key, e] of Object.entries(k.provenance)) {
      if (!key.startsWith(prefix)) continue;
      const [indexText, ...parts] = key.slice(prefix.length).split('.');
      const n = Number(indexText);
      if (n < index) next[key] = e;
      else if (n > index) next[prefix + [n - 1, ...parts].join('.')] = e;
    }
    k.provenance = next;
  }
  parent.replaceChildren();
  const basics = document.createElement('details');
  basics.open = true;
  const title = document.createElement('summary');
  title.textContent = 'Personal information';
  basics.append(title);
  const basicsBody = document.createElement('div');
  basicsBody.className = 'section-body field-grid';
  basics.append(basicsBody);
  parent.append(basics);
  for (const [key, label, type] of [
    ['name', 'Full name', 'text'],
    ['email', 'Email', 'email'],
    ['phone', 'Phone', 'tel']
  ] as const)
    field(
      basicsBody,
      label,
      k[key],
      (v) => {
        k[key] = v;
        mark(key);
      },
      type
    );
  const derivedName = resolveNameParts(k);
  {
    const firstInput = field(
      basicsBody,
      'First name',
      k.firstName || '',
      (v) => {
        k.firstName = v;
        mark('firstName');
      },
      'text'
    );
    field(basicsBody, 'Middle name', k.middleName || '', (v) => {
      k.middleName = v;
      mark('middleName');
    });
    const lastInput = field(
      basicsBody,
      'Last name',
      k.lastName || '',
      (v) => {
        k.lastName = v;
        mark('lastName');
      },
      'text'
    );
    if (!k.firstName && !k.lastName && !derivedName.uncertain && derivedName.firstName && derivedName.lastName) {
      firstInput.placeholder = derivedName.firstName;
      lastInput.placeholder = derivedName.lastName;
    }
  }
  function section(title: string) {
    const d = document.createElement('details');
    const s = document.createElement('summary');
    s.textContent = title;
    const body = document.createElement('div');
    body.className = 'section-body';
    d.append(s, body);
    parent.append(d);
    return { details: d, body };
  }
  const loc = section('Location (optional)');
  const locGrid = document.createElement('div');
  locGrid.className = 'field-grid';
  loc.body.append(locGrid);
  const locationInputs: Record<string, HTMLInputElement | HTMLTextAreaElement> = {};
  for (const key of ['country', 'state', 'city', 'postalCode', 'street'] as const)
    locationInputs[key] = field(
      locGrid,
      key === 'postalCode' ? 'Postal code' : key[0].toUpperCase() + key.slice(1),
      k.location[key],
      (v) => {
        k.location[key] = v;
        markPart('location', k.location, key);
      }
    );
  let geoPromise: Promise<{ country: string; state: string; city: string }[]> | undefined;
  for (const key of ['country', 'state', 'city'] as const) {
    const input = locationInputs[key];
    const suggestions = document.createElement('div');
    suggestions.className = 'suggestions';
    input.parentElement!.append(suggestions);
    let generation = 0;
    input.addEventListener('input', async () => {
      const id = ++generation;
      const q = input.value.toLowerCase();
      suggestions.replaceChildren();
      if (q.length < 2) return;
      try {
        geoPromise ??= fetch(chrome.runtime.getURL('locations.json')).then((r) => {
          if (!r.ok) throw Error('Location catalog unavailable');
          return r.json();
        });
        const data = await geoPromise;
        if (id !== generation) return;
        const matches = data.filter(
          (v) =>
            v[key].toLowerCase().startsWith(q) &&
            (key === 'country' ||
              !k.location.country ||
              v.country.toLowerCase() === k.location.country.toLowerCase()) &&
            (key !== 'city' || !k.location.state || v.state.toLowerCase() === k.location.state.toLowerCase())
        );
        const seen = new Set<string>();
        for (const row of matches) {
          const label =
            key === 'city'
              ? `${row.city}, ${row.state}, ${row.country}`
              : key === 'state'
                ? `${row.state}, ${row.country}`
                : row.country;
          if (seen.has(label)) continue;
          seen.add(label);
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = label;
          b.onclick = () => {
            if (k.location.country !== row.country) {
              k.location.state = '';
              k.location.city = '';
            }
            if (key === 'state' && k.location.state !== row.state) k.location.city = '';
            k.location.country = row.country;
            if (key !== 'country') k.location.state = row.state;
            if (key === 'city') k.location.city = row.city;
            for (const part of ['country', 'state', 'city'])
              locationInputs[part].value = k.location[part as keyof typeof k.location];
            markPart('location', k.location, key);
            suggestions.replaceChildren();
          };
          suggestions.append(b);
          if (seen.size === 12) break;
        }
      } catch {
        suggestions.textContent = 'Suggestions unavailable. Manual entry is still available.';
      }
    });
  }
  const skillSection = section('Skills (optional)');
  chips(
    skillSection.body,
    'Skills',
    k.skills,
    skillSuggestions,
    (v) => {
      const previous = k.skills;
      k.skills = v;
      const evidence = Object.fromEntries(previous.map((s, i) => [s, k.provenance[`skills.${i}`]]));
      for (const path of Object.keys(k.provenance)) if (path.startsWith('skills.')) delete k.provenance[path];
      v.forEach((s, i) => (k.provenance[`skills.${i}`] = evidence[s] || { origin: 'user-provided' }));
    },
    canonicalSkill
  );
  const linkDatalistId = 'saved-links-options';
  const linkDatalist = document.createElement('datalist');
  linkDatalist.id = linkDatalistId;
  function syncLinkDatalist() {
    linkDatalist.replaceChildren();
    for (const l of k.links) {
      if (!l.url) continue;
      const o = document.createElement('option');
      o.value = l.url;
      o.label = l.type || 'Link';
      linkDatalist.append(o);
    }
  }
  function unassignedLinks() {
    const used = new Set<string>();
    for (const p of k.projects) {
      if (p.repository) used.add(p.repository.toLowerCase());
      if (p.liveDemo) used.add(p.liveDemo.toLowerCase());
    }
    for (const a of k.achievements) {
      if (a.supportingLink) used.add(a.supportingLink.toLowerCase());
    }
    return k.links.filter((l) => l.url && !used.has(l.url.toLowerCase()));
  }
  parent.append(linkDatalist);
  const links = section('Professional profiles (optional)');
  const linkStatus = document.createElement('p');
  linkStatus.className = 'helper-text';
  links.body.append(linkStatus);
  const linkList = document.createElement('div');
  linkList.className = 'link-list';
  links.body.append(linkList);
  function updateLinkStatus() {
    syncLinkDatalist();
    const free = unassignedLinks();
    linkStatus.textContent = free.length
      ? `${free.length} unassigned link${free.length === 1 ? '' : 's'} — select them directly inside Projects or Achievements, or keep them here.`
      : 'All links are assigned or ready to use.';
  }
  function renderLinks(editIndex = -1) {
    linkList.replaceChildren();
    k.links.forEach((row, i) => {
      const box = document.createElement('div');
      box.className = 'link-row';
      const summary = document.createElement('button');
      summary.type = 'button';
      summary.className = 'link-summary btn-ghost';
      const inputs = document.createElement('div');
      inputs.className = 'link-fields';
      inputs.hidden = editIndex !== i;
      const describe = () => {
        summary.textContent = (row.type || 'Link') + ' · ' + (row.url || 'New link').replace(/^https?:\/\//, '');
        summary.title = row.url || '';
      };
      describe();
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn-ghost btn-sm';
      edit.textContent = inputs.hidden ? 'Edit' : 'Done';
      summary.onclick = edit.onclick = () => {
        inputs.hidden = !inputs.hidden;
        edit.textContent = inputs.hidden ? 'Edit' : 'Done';
        if (!inputs.hidden) inputs.querySelector('input')?.focus();
      };
      const typeInput = field(
        inputs,
        'Profile type',
        row.type || '',
        (v) => {
          row.type = v;
          markPart(`links.${i}`, row, 'type');
          describe();
        },
        'text',
        linkTypes
      );
      const urlInput = field(
        inputs,
        'Profile URL',
        row.url || '',
        (v) => {
          row.url = v;
          // Infer type afresh from an edited, valid URL. Keep explicit types.
          if (safeLink(v) && pending(k.provenance['links.' + i + '.type']) && row.type === classifyLink(v)) {
            typeInput.value = row.type;
            markPart('links.' + i, row, 'type');
          }
          describe();
          markPart(`links.${i}`, row, 'url');
          updateLinkStatus();
          const safe = safeLink(v);
          if (openLink) {
            if (safe) {
              openLink.href = safe;
              openLink.hidden = false;
            } else openLink.hidden = true;
          }
        },
        'url'
      );
      urlInput.placeholder = 'https://…';
      const actions = document.createElement('div');
      actions.className = 'link-row-actions';
      const openLink = document.createElement('a');
      openLink.className = 'link-open';
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
      openLink.textContent = '↗';
      openLink.setAttribute('aria-label', 'Open link');
      openLink.title = 'Open in new tab';
      const initialSafe = safeLink(row.url || '');
      if (initialSafe) openLink.href = initialSafe;
      else openLink.hidden = true;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-ghost btn-sm';
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Remove link');
      remove.title = 'Remove link';
      remove.onclick = () => {
        removeEvidence('links', i);
        k.links.splice(i, 1);
        renderLinks();
      };
      actions.append(openLink, edit, remove);
      box.append(summary, actions, inputs);
      linkList.append(box);
    });
    updateLinkStatus();
  }
  const addLink = document.createElement('button');
  addLink.type = 'button';
  addLink.className = 'btn-secondary btn-sm';
  addLink.textContent = 'Add professional link';
  addLink.onclick = () => {
    k.links.push({ type: '', url: '' });
    renderLinks(k.links.length - 1);
  };
  links.body.append(addLink);
  renderLinks();
  const sectionRenderers = {} as Record<Section, () => void>;
  function convertEntry(row: Entry, to: Section): Entry {
    const primary = row.title || row.name || row.role || row.institution || row.company || '';
    const body = row.description || row.responsibilities || row.notes || '';
    const link = row.supportingLink || row.repository || row.liveDemo || '';
    const preserved = Object.entries(row)
      .filter(([, value]) => value)
      .map(([key, value]) => key + ' — ' + value)
      .join('\n');
    if (to === 'achievements')
      return { type: 'Other', title: primary, description: body, supportingLink: link, notes: preserved };
    if (to === 'projects')
      return {
        name: primary,
        description: body,
        technologies: row.technologies || '',
        repository: /github\.com/i.test(link) ? link : '',
        liveDemo: link && !/github\.com/i.test(link) ? link : '',
        personalContributions: '',
        notes: preserved
      };
    if (to === 'experience')
      return {
        company: row.company || '',
        role: primary,
        employmentType: row.employmentType || '',
        startDate: row.startDate || '',
        endDate: row.endDate || '',
        responsibilities: body || primary,
        notes: preserved
      };
    return {
      institution: primary,
      degree: row.degree || '',
      specialization: row.specialization || '',
      startYear: row.startYear || '',
      graduationYear: row.graduationYear || '',
      grade: row.grade || '',
      notes: preserved || primary
    };
  }
  for (const key of Object.keys(entryFields) as Section[]) {
    const group = section(key[0].toUpperCase() + key.slice(1) + ' (optional)');
    const rows = document.createElement('div');
    group.body.append(rows);
    function renderRows(editIndex = -1) {
      rows.replaceChildren();
      k[key].forEach((row, i) => {
        const card = document.createElement('div');
        card.className = 'entry-card';
        const head = document.createElement('div');
        head.className = 'entry-card-head';
        const title = document.createElement('span');
        title.className = 'entry-card-title';
        const edit = document.createElement('button');
        edit.className = 'btn-ghost btn-sm';
        edit.type = 'button';
        const grid = document.createElement('div');
        grid.hidden = i !== editIndex;
        const describe = () => {
          const name = row.name || row.title || row.institution || row.role || row.company || key + ' ' + (i + 1);
          title.textContent = name;
          const sub = [
            row.technologies,
            row.degree,
            row.graduationYear,
            row.company !== name ? row.company : '',
            row.type
          ]
            .filter(Boolean)
            .join(' · ');
          if (sub) {
            const info = document.createElement('small');
            info.textContent = sub;
            title.append(info);
          }
          edit.textContent = grid.hidden ? 'Edit' : 'Done';
          edit.setAttribute('aria-expanded', String(!grid.hidden));
        };
        describe();
        edit.onclick = () => {
          grid.hidden = !grid.hidden;
          describe();
          if (!grid.hidden) grid.querySelector('input,select')?.scrollIntoView({ block: 'nearest' });
        };
        grid.addEventListener('input', describe);
        const controls = document.createElement('div');
        controls.className = 'entry-card-controls';
        const move = document.createElement('select');
        move.className = 'entry-move';
        move.setAttribute('aria-label', `Move ${key} ${i + 1} to section`);
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Move to…';
        move.append(placeholder);
        for (const target of Object.keys(entryFields) as Section[]) {
          if (target === key) continue;
          const o = document.createElement('option');
          o.value = target;
          o.textContent = target[0].toUpperCase() + target.slice(1);
          move.append(o);
        }
        move.onchange = () => {
          const target = move.value as Section;
          if (!target) return;
          const oldEvidence = k.provenance[`${key}.${i}`];
          const moved = convertEntry(row, target);
          removeEvidence(key, i);
          k[key].splice(i, 1);
          k[target].push(moved);
          if (oldEvidence)
            k.provenance[`${target}.${k[target].length - 1}`] = {
              ...oldEvidence,
              origin: oldEvidence.sourceId ? 'resume-extracted' : 'user-provided'
            };
          renderRows();
          sectionRenderers[target]?.();
          updateLinkStatus();
        };
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn-ghost btn-sm';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', 'Remove ' + key + ' entry');
        remove.onclick = () => {
          removeEvidence(key, i);
          k[key].splice(i, 1);
          renderRows();
          updateLinkStatus();
        };
        controls.append(edit, remove);
        head.append(title, controls);
        card.append(head);
        grid.className = 'field-grid';
        grid.append(move);
        for (const f of entryFields[key]) {
          const labelText = f === 'name' ? 'Project name' : titles[f] || f[0].toUpperCase() + f.slice(1);
          if (key === 'achievements' && f === 'type') {
            const wrap = document.createElement('label');
            wrap.textContent = labelText;
            const sel = document.createElement('select');
            sel.setAttribute('aria-label', labelText);
            const current = row[f] || 'Other';
            const opts = [...new Set([...achievementTypes, current])];
            for (const opt of opts) {
              const o = document.createElement('option');
              o.value = opt;
              o.textContent = opt;
              sel.append(o);
            }
            sel.value = current;
            sel.onchange = () => {
              row[f] = sel.value;
              markPart(`${key}.${i}`, row, f);
            };
            wrap.append(sel);
            grid.append(wrap);
            continue;
          }
          const isWide = /description|responsibilities|Contributions/.test(f);
          const isLink = /repository|liveDemo|supportingLink/.test(f);
          const el = field(
            grid,
            labelText,
            row[f] || '',
            (v) => {
              row[f] = v;
              markPart(`${key}.${i}`, row, f);
              if (isLink) updateLinkStatus();
            },
            isWide ? 'textarea' : /Date$/.test(f) ? 'date' : isLink ? 'url' : 'text'
          );
          if (isLink) {
            el.setAttribute('list', linkDatalistId);
            el.placeholder = 'Leave blank or pick a saved link…';
          }
          if (isWide) el.parentElement!.classList.add('field-span-full');
        }
        if (row.notes) {
          const notesEl = field(grid, 'Source notes', row.notes, (v) => (row.notes = v), 'textarea');
          notesEl.parentElement!.classList.add('field-span-full');
        }
        card.append(grid);
        rows.append(card);
      });
    }
    sectionRenderers[key] = renderRows;
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn-secondary btn-sm';
    add.textContent = 'Add ' + key;
    add.onclick = () => {
      k[key].push({});
      renderRows(k[key].length - 1);
    };
    group.body.append(add);
    renderRows();
  }
  const prefs = section('Job preferences (optional)');
  prefs.details.dataset.preferences = 'true';
  prefs.details.classList.add('prefs-details');
  for (const [key, label, options] of [
    ['roles', 'Preferred roles', roles],
    [
      'employment',
      'Employment types',
      ['Internship', 'Full-time', 'Part-time', 'Contract', 'Flexible', 'Not decided']
    ],
    ['workMode', 'Work modes', ['Remote', 'Hybrid', 'On-site', 'Flexible', 'Not decided']],
    ['locations', 'Preferred locations', []],
    [
      'industries',
      'Preferred industries',
      ['Technology', 'Finance', 'Healthcare', 'Education', 'Manufacturing', 'Flexible']
    ]
  ] as [string, string, string[]][]) {
    chips(
      prefs.body,
      label,
      (k.preferences[key] as string[]) || [],
      (q) => options.filter((v) => v.toLowerCase().includes(q.toLowerCase())),
      (v) => {
        k.preferences[key] = v;
        mark('preferences');
      }
    );
  }
  const prefGrid = document.createElement('div');
  prefGrid.className = 'field-grid';
  prefs.body.append(prefGrid);
  const prefFields: Record<string, string[]> = {
    relocation: ['Yes', 'No', 'Flexible', 'Not decided', 'Not applicable'],
    noticePeriod: ['Immediate', '15 days', '30 days', '60 days', '90 days', 'Negotiable', 'Not applicable'],
    internshipDuration: ['3 months', '6 months', '12 months', 'Flexible', 'Not applicable'],
    workingHours: ['20 hours/week', '40 hours/week', 'Flexible', 'Not decided'],
    compensation: ['Negotiable', 'Not decided', 'Not applicable'],
    currency: ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'],
    paymentPeriod: ['Hour', 'Month', 'Year', 'Negotiable'],
    workAuthorization: ['Authorized', 'Sponsorship required', 'Not decided', 'Not applicable'],
    answerLength: ['Short', 'Medium', 'Detailed', 'Flexible'],
    writingTone: ['Professional', 'Concise', 'Friendly', 'Technical', 'Flexible']
  };
  for (const [key, options] of Object.entries(prefFields))
    field(
      prefGrid,
      key.replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase()),
      String(k.preferences[key] || ''),
      (v) => {
        k.preferences[key] = v;
        mark('preferences');
      },
      'text',
      options
    );
  field(
    prefGrid,
    'Earliest available start date',
    String(k.preferences.startDate || ''),
    (v) => (k.preferences.startDate = v),
    'date'
  );
  if (Object.keys(k.legacy).length) {
    const old = section('Previous profile notes (preserved)');
    const oldGrid = document.createElement('div');
    oldGrid.className = 'field-stack';
    old.body.append(oldGrid);
    for (const [key, v] of Object.entries(k.legacy))
      field(oldGrid, key, v, (value) => (k.legacy[key] = value), 'textarea');
  }
  if (quick) {
    const items: [string, number][] = [
      ['skills', k.skills.length],
      ['education', k.education.length],
      ['roles', k.experience.length],
      ['projects', k.projects.length],
      ['achievements', k.achievements.length],
      ['links', k.links.length]
    ];
    if (items.some(([, count]) => count > 0)) {
      const summary = document.createElement('div');
      summary.className = 'extraction-summary';
      for (const [label, count] of items) {
        if (!count) continue;
        const pill = document.createElement('span');
        pill.className = 'summary-pill';
        pill.textContent = `${count} ${count === 1 ? label.replace(/s$/, '') : label}`;
        summary.append(pill);
      }
      basics.before(summary);
    }
  }
  const sectionKeys: Record<string, string> = {
    'Personal information': 'personal',
    Location: 'location',
    'Professional profiles': 'links',
    'Job preferences': 'preferences'
  };
  const refreshSummaries = () => {
    for (const detail of parent.querySelectorAll<HTMLDetailsElement>(':scope > details')) {
      const title = detail.querySelector('summary')!;
      const name = detail.dataset.title || title.textContent!.replace(' (optional)', '');
      detail.dataset.title = name;
      const key = sectionKeys[name] || name.toLowerCase();
      detail.dataset.section = key;
      const records = k[key as keyof Knowledge];
      const count = Array.isArray(records) ? records.length : undefined;
      title.textContent = name + (count === undefined ? '' : ' (' + count + ')');
      const pending = pendingClaims(k).some(
        ({path}) =>
          (key === 'personal'
            ? ['name', 'firstName', 'middleName', 'lastName', 'email', 'phone'].includes(path)
            : path === key || path.startsWith(key + '.'))
      );
      if (pending) {
        const flag = document.createElement('small');
        flag.textContent = 'Review';
        title.append(flag);
      }
    }
  };
  refreshSummaries();
  parent.querySelectorAll('details').forEach((section) => {
    section.addEventListener('change', refreshSummaries);
    section.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('button')) refreshSummaries();
    });
  });
  const evidence = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = 'Sources and individual approvals';
  evidence.append(heading);
  const entries = document.createElement('div');
  entries.className = 'section-body';
  evidence.append(entries);
  evidence.ontoggle = () => {
    if (!evidence.open) return;
    entries.replaceChildren();
    for (const [path, fact] of Object.entries(k.provenance)) {
      if (!fact.sourceId) continue;
      const value: unknown = path.split('.').reduce((value: unknown, part) =>
        value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined, k);
      if (typeof value !== 'string' || !value) continue;
      const row = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = path + ' · ' + value;
      const excerpt = document.createElement('p');
      excerpt.className = 'helper-text';
      excerpt.textContent = (fact.method === 'ai' ? 'AI · ' : '') + (fact.uncertain ? 'Uncertain interpretation · ' : '') + (fact.excerpt || 'Check the original file.');
      row.append(title, excerpt);
      if (fact.origin === 'ai-generated' || fact.origin === 'resume-extracted') {
        const approve = document.createElement('button');
        approve.type = 'button';
        approve.className = 'btn-secondary btn-sm';
        approve.textContent = 'Confirm this fact';
        approve.onclick = () => {
          reconcileReview(k, [path]);
          approve.disabled = true;
          approve.textContent = 'Confirmed · save profile';
          refreshSummaries();
        };
        row.append(approve);
      }
      entries.append(row);
    }
  };
  if (Object.values(k.provenance).some(e => e?.sourceId)) parent.append(evidence);
  return () => k;
}
