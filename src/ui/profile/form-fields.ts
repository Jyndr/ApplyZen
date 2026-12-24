import { skillGroups, unique } from '../../features/profile/skill-catalog';
let counter = 0;
export function field(
  parent: HTMLElement,
  label: string,
  value: string,
  change: (v: string) => void,
  type = 'text',
  options: string[] = []
) {
  const wrap = document.createElement('label');
  wrap.textContent = label;
  const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
  input.value = value;
  input.setAttribute('aria-label', label);
  input.setAttribute('name', label === 'Full name' ? 'name' : label.toLowerCase());
  if (input instanceof HTMLInputElement) input.type = type === 'textarea' ? 'text' : type;
  input.addEventListener('input', () => change(input.value));
  if (options.length) {
    const list = document.createElement('datalist');
    list.id = 'choices-' + counter++;
    for (const v of options) {
      const o = document.createElement('option');
      o.value = v;
      list.append(o);
    }
    input.setAttribute('list', list.id);
    wrap.append(list);
  }
  wrap.append(input);
  parent.append(wrap);
  return input;
}
export function chips(
  parent: HTMLElement,
  label: string,
  values: string[],
  suggest: (q: string) => string[],
  onChange: (v: string[]) => void,
  canonical = (s: string) => s.trim()
) {
  const box = document.createElement('fieldset');
  box.className = 'chip-group';
  const legend = document.createElement('legend');
  legend.textContent = label;
  box.append(legend);
  const selected = document.createElement('div');
  selected.className = 'chip-list';
  box.append(selected);
  const input = field(box, 'Search ' + label, '', () => {});
  input.placeholder = 'Type to search or press Enter to add custom…';
  const results = document.createElement('div');
  results.className = 'suggestions';
  box.append(results);
  function render() {
    selected.replaceChildren();
    const categories = new Map<string, HTMLElement>();
    const displayed = new Set<string>();
    for (const v of values) {
      const name = canonical(v);
      if (displayed.has(name.toLowerCase())) continue;
      displayed.add(name.toLowerCase());
      const category =
        label === 'Skills'
          ? Object.keys(skillGroups).find((group) => skillGroups[group].includes(name)) || 'Custom'
          : '';
      if (!categories.has(category)) {
        const group = document.createElement('div');
        group.className = 'chip-category';
        if (category) {
          const heading = document.createElement('small');
          heading.textContent = category;
          group.append(heading);
        }
        selected.append(group);
        categories.set(category, group);
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = name + ' ×';
      b.setAttribute('aria-label', 'Remove ' + name);
      b.onclick = () => {
        values = values.filter((x) => canonical(x).toLowerCase() !== name.toLowerCase());
        onChange(values);
        render();
      };
      categories.get(category)!.append(b);
    }
  }
  function add(v: string) {
    if (!v.trim()) return;
    if (!values.some((x) => canonical(x).toLowerCase() === canonical(v).toLowerCase())) {
      values = unique([...values, canonical(v)]);
      onChange(values);
    }
    input.value = '';
    results.replaceChildren();
    render();
  }
  input.oninput = () => {
    results.replaceChildren();
    const q = input.value.trim();
    for (const chip of selected.querySelectorAll<HTMLElement>('.chip'))
      chip.hidden = !!q && !chip.textContent?.toLowerCase().includes(q.toLowerCase());
    for (const group of selected.querySelectorAll<HTMLElement>('.chip-category'))
      group.hidden = !group.querySelector('.chip:not([hidden])');
    if (!q) return;
    for (const v of unique([...suggest(q).slice(0, 12), canonical(q)])) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = v;
      b.onclick = () => add(v);
      results.append(b);
    }
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      add(input.value);
    }
  };
  parent.append(box);
  render();
}
