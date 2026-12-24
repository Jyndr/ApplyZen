export function clean(text: string | null | undefined): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

export function cleanQuestionHeading(text: string | null | undefined): string {
  return clean(text)
    .replace(/\s*\*\s*$/, '')
    .trim();
}

export function dispatchClick(el: Element) {
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  if (el instanceof HTMLElement) el.click();
  else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
