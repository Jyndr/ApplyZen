export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function preserveFieldFocus(output: HTMLElement) {
  // Capture focus & caret inside the active side-panel input so background website updates never clobber typing.
  const prevActive = document.activeElement;
  let restoreFocus: { key?: string; aria?: string | null; start?: number | null; end?: number | null } | undefined;
  if (
    prevActive &&
    output.contains(prevActive) &&
    (prevActive instanceof HTMLInputElement ||
      prevActive instanceof HTMLTextAreaElement ||
      prevActive instanceof HTMLSelectElement)
  ) {
    const card = prevActive.closest('[data-field-key]');
    restoreFocus = {
      key: card?.getAttribute('data-field-key') || undefined,
      aria: prevActive.getAttribute('aria-label'),
      start:
        prevActive instanceof HTMLInputElement || prevActive instanceof HTMLTextAreaElement
          ? prevActive.selectionStart
          : null,
      end:
        prevActive instanceof HTMLInputElement || prevActive instanceof HTMLTextAreaElement
          ? prevActive.selectionEnd
          : null
    };
  }
  return () => {
    if (restoreFocus?.key) {
      const card = output.querySelector(`[data-field-key="${CSS.escape(restoreFocus.key)}"]`);
      const target = restoreFocus.aria
        ? card?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
            `[aria-label="${CSS.escape(restoreFocus.aria)}"]`
          )
        : card?.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
            'input, textarea, select'
          );
      if (target) {
        target.focus();
        if (
          restoreFocus.start !== null &&
          restoreFocus.start !== undefined &&
          (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
          target.type !== 'checkbox' &&
          target.type !== 'radio' &&
          target.type !== 'number' &&
          target.type !== 'date' &&
          target.type !== 'email'
        ) {
          try {
            target.setSelectionRange(restoreFocus.start, restoreFocus.end ?? restoreFocus.start);
          } catch {
            // Unsupported input type for selection range.
          }
        }
      }
    }
  };
}
