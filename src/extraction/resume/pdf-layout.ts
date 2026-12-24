export type Fragment = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean };
const endsWithUrl = (s: string) => /https?:\/\/\S+$/.test(s.trimEnd());
// Geometric ordering is a heuristic; raw content-stream text is retained separately.
export function layoutText(items: Fragment[], width: number) {
  const nonempty = items.filter((i) => i.str.trim());
  const split = width / 2;
  const left = nonempty.filter((i) => i.transform[4] < split && i.transform[4] + i.width < split - 8);
  const right = nonempty.filter((i) => i.transform[4] > split + 8);
  const crossing = nonempty.filter((i) => i.transform[4] < split && i.transform[4] + i.width >= split - 8);
  const twoColumns = left.length >= 4 && right.length >= 4 && crossing.length <= 2;
  function shouldJoinWithoutSpace(prev: Fragment, item: Fragment, gap: number) {
    const p = prev.str.trim(),
      n = item.str.trim();
    if (!p || !n) return false;
    // Prevent PDF drop-caps / small-caps headers (e.g. larger "J" followed by "AYENDRA") from splitting a single word.
    if (/^[A-Z]$/.test(p) && /^[A-Za-z]{2,}/.test(n)) {
      const dropCap = prev.height > item.height * 1.12;
      const tightKerning = gap <= Math.max(2.8, Math.min(prev.height, item.height) * 0.32);
      if (dropCap && gap <= Math.max(4, prev.height * 0.45)) return true;
      if (tightKerning) return true;
    }
    return false;
  }
  function rows(parts: Fragment[]) {
    const sorted = [...parts].sort((a, b) =>
      Math.abs(b.transform[5] - a.transform[5]) > 3
        ? b.transform[5] - a.transform[5]
        : a.transform[4] - b.transform[4]
    );
    let output = '',
      prev: Fragment | undefined;
    for (const item of sorted) {
      if (prev) {
        const same = Math.abs(item.transform[5] - prev.transform[5]) <= 3;
        const gap = item.transform[4] - (prev.transform[4] + prev.width);
        if (!same) output += '\n';
        else if (/\s$/.test(output) || /^\s/.test(item.str)) output += '';
        else if (shouldJoinWithoutSpace(prev, item, gap)) output += '';
        else if (endsWithUrl(prev.str) || gap > Math.max(1, Math.min(prev.height, item.height) * 0.12))
          output += ' ';
      }
      output += item.str;
      prev = item;
    }
    return output;
  }
  if (!twoColumns) return { text: rows(nonempty), twoColumns: false };
  const bodyTop = Math.max(...right.map((i) => i.transform[5]));
  const header = nonempty.filter((i) => i.transform[5] > bodyTop + 5);
  const body = nonempty.filter((i) => !header.includes(i));
  return {
    text: [
      rows(header),
      rows(body.filter((i) => i.transform[4] < split)),
      rows(body.filter((i) => i.transform[4] >= split))
    ]
      .filter(Boolean)
      .join('\n\n'),
    twoColumns: true
  };
}

// Attach only to overlapping text on one baseline. Repeated labels retain identity.
// Trailing space prevents adjacent tokens (e.g. right-aligned dates) from merging into URLs.
export function associateAnnotations(items: Fragment[], annotations: { url: string; rect: number[] }[]) {
  const result = items.map((i) => ({ ...i }));
  let uncertain = 0;
  for (const a of annotations) {
    const [rx1, ry1, rx2, ry2] = a.rect;
    const x1 = Math.min(rx1, rx2),
      x2 = Math.max(rx1, rx2),
      y1 = Math.min(ry1, ry2),
      y2 = Math.max(ry1, ry2);
    const matches = items
      .map((i, index) => ({
        i,
        index,
        overlap: Math.min(i.transform[4] + i.width, x2) - Math.max(i.transform[4], x1)
      }))
      .filter(
        ({ i, overlap }) =>
          overlap > Math.min(2, Math.max(0.5, i.width * 0.15)) &&
          i.transform[5] >= y1 - 3 &&
          i.transform[5] <= y2 + 3
      );
    if (
      !matches.length ||
      Math.max(...matches.map((m) => m.i.transform[5])) - Math.min(...matches.map((m) => m.i.transform[5])) > 4
    ) {
      uncertain++;
      continue;
    }
    const last = matches.sort((a, b) => a.i.transform[4] - b.i.transform[4]).at(-1)!;
    if (!result[last.index].str.includes(a.url)) result[last.index].str += ` ${a.url} `;
  }
  return { items: result, uncertain };
}
