import type { DiscoveredWidget, WidgetAdapter } from '../core/questions/widget-model';
import { clean, cleanQuestionHeading, dispatchClick, norm, wait } from './widget-dom';
export function zohoRowLabel(el: Element): { label: string; source: DiscoveredWidget['labelSource'] } | undefined {
  // Tabular cells (Education / Experience repeatable rows)
  if (el.closest('rec-tabular-component')) {
    const id = el.id || el.getAttribute('lt-prop-id') || '';
    const durMatch = id.match(/(from|to)_(month|year)$/i);
    if (durMatch) {
      const side = durMatch[1].toLowerCase() === 'from' ? 'From' : 'To';
      const unit = durMatch[2].toLowerCase() === 'month' ? 'Month' : 'Year';
      return { label: `${side} ${unit}`, source: 'attribute' };
    }
    const zcqaHost = el.closest('[data-zcqa]');
    const zcqa = zcqaHost?.getAttribute('data-zcqa') || '';
    if (zcqa && !/^rec-sel$/i.test(zcqa)) {
      const cleaned = zcqa
        .replace(/^_+|_\d+_\d+$/g, '')
        .replace(/[_-]+/g, ' ')
        .trim();

      if (cleaned) return { label: cleaned, source: 'attribute' };
    }
    const tabularCell = el.closest('.cw-tabular-field, .zcrm-tabular-col, td, .cw-checkbox-row, label');
    const lblNode = tabularCell?.querySelector(
      'label, .cw-tabular-label, .crc-label-text, span.label, .cw-checkbox-label'
    );
    const txt = cleanQuestionHeading(lblNode?.textContent);
    if (txt && txt.length <= 80 && !/loading|no results/i.test(txt)) {
      return { label: txt, source: 'wrapping-label' };
    }
    const rowSibling = el.parentElement?.querySelector('span, label');
    const sibTxt = cleanQuestionHeading(rowSibling?.textContent);
    if (sibTxt && sibTxt.length <= 60) return { label: sibTxt, source: 'wrapping-label' };
  }

  const row = el.closest('.crc-form-row');
  if (row) {
    const spanLabel = row.querySelector(
      'label.crm-from-label .crc-label-text > span:first-child, label.crm-from-label > span:first-child'
    );
    const txt = cleanQuestionHeading(spanLabel?.textContent);
    if (txt) return { label: txt, source: 'wrapping-label' };

    const lbl = row.querySelector('label.crm-from-label');
    if (lbl) {
      const clone = lbl.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('rec-form-tooltip, .crc-form-mandatory, lyte-yield').forEach((n) => n.remove());
      const lblTxt = cleanQuestionHeading(clone.textContent);
      if (lblTxt) return { label: lblTxt, source: 'wrapping-label' };
    }
  }

  // Attachment wrappers in Zoho (Photo / Resume doublewrapper)
  const zcqa = el.closest('[data-zcqa]')?.getAttribute('data-zcqa') || '';

  if (zcqa.startsWith('manual_') || zcqa.startsWith('rec_')) {
    const cleaned = zcqa
      .replace(/^(?:manual_|rec_)/, '')
      .replace(/__s$/, '')
      .replace(/[_$]+/g, ' ')
      .trim();
    if (cleaned) return { label: cleaned, source: 'attribute' };
  }
  return undefined;
}

export function zohoDropdownOptions(dd: Element): string[] {
  return Array.from(dd.querySelectorAll('lyte-drop-item'))
    .map((item) => clean(item.textContent || item.getAttribute('data-value')))
    .filter((t) => t && !/^(-?none-?|loading|no results found|select|choose)$/i.test(t));
}

export function zohoDropdownValue(dd: Element): string {
  const btn = dd.querySelector('lyte-drop-button');
  const txt = clean(btn?.textContent);
  if (txt && !/^(-?none-?|loading|select|choose|select one\.{0,3}|month|year)$/i.test(txt)) return txt;
  const sel = clean(dd.getAttribute('lt-prop-selected'));
  if (sel && !/^(-?none-?|null|undefined|month|year)$/i.test(sel)) return sel;
  return '';
}

export async function fillLyteWidget(
  doc: Document,
  adapter: WidgetAdapter,
  first: Element,
  value: string,
  targetText: string,
  setNativeValueFn: (el: HTMLInputElement | HTMLTextAreaElement, value: string) => void
) {
  if (adapter === 'zoho-dropdown') {
    if (zohoDropdownValue(first)) return { ok: false, reason: 'Already filled' };
    const trigger = first.querySelector('lyte-drop-button, .lyteDummyEventContainer') || first;
    dispatchClick(trigger);
    await wait(120);
    const localItems = Array.from(first.querySelectorAll('lyte-drop-item'));
    const activeBoxes = Array.from(doc.querySelectorAll('lyte-drop-box:not(.lyteDropdownHidden) lyte-drop-item'));
    const candidates = [...localItems, ...activeBoxes];
    const match = candidates.find((item) => {
      const txt = norm(clean(item.textContent));
      const val = norm(clean(item.getAttribute('data-value')));
      return txt === targetText || (val && val === targetText);
    });
    if (!match) return { ok: false, reason: 'Matching option not found' };
    dispatchClick(match);
    await wait(80);
    const after = zohoDropdownValue(first);
    const ok = !after || norm(after) === targetText || match.getAttribute('aria-selected') === 'true';
    return { ok, reason: ok ? undefined : 'Dropdown option was not accepted' };
  }

  if (adapter === 'zoho-autocomplete' && first instanceof HTMLInputElement) {
    if (first.value.trim().length > 0) return { ok: false, reason: 'Already filled' };
    setNativeValueFn(first, value);
    await wait(120);
    const ac = first.closest('lyte-autocomplete, lyte-dropdown');
    if (ac) {
      const matchItem = Array.from(ac.querySelectorAll('lyte-drop-item')).find(
        (item) => norm(clean(item.textContent)) === norm(value)
      );
      if (matchItem) dispatchClick(matchItem);
    }
    const ok = first.value.trim().length > 0;
    return { ok, reason: ok ? undefined : 'Autocomplete value rejected' };
  }

  if (adapter === 'zoho-skills' && first instanceof HTMLInputElement) {
    const skills = value
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!skills.length) return { ok: false, reason: 'No skills to fill' };
    for (const skill of skills.slice(0, 15)) {
      setNativeValueFn(first, skill);
      first.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })
      );
      first.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      await wait(40);
    }
    const skillWrap = first.closest('rec-skills-component, skills-tag');
    const tagCount =
      skillWrap?.querySelectorAll('.skillset-chip, .skills-chip, .tag, [class*="chip"], [class*="selected-skill"]')
        .length || 0;
    const ok = tagCount > 0 || first.value.trim().length > 0;
    return { ok, reason: ok ? undefined : 'Skill entry rejected' };
  }

  return { ok: false, reason: 'Unsupported control' };
}
