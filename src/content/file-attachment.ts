import type { FillPayloadItem } from '../core/answers/answer-resolver';
import { incompatibility, sizeLimit } from '../features/resume/resume-selection';
function decodeBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const uploadContainer =
  '[role="listitem"], [data-question-id], .question-card, .form-field, .form-group, [data-dropzone], .dropzone, fieldset';
const receiptSelector = '[data-uploaded-file], .uploaded-file, [class*="upload-success"]';

const uploadSettleMs = 500;

function visibleSignal(host: Element | null, selector: string) {
  return [...(host?.querySelectorAll(selector) || [])].find((el) => {
    if (el.closest('[hidden],[aria-hidden="true"]') || !el.getClientRects().length) return false;
    if (el.getAttribute('role') === 'alert' && !el.textContent?.trim()) return false;
    return getComputedStyle(el).visibility !== 'hidden';
  });
}

export function uploadReceipt(host: Element | null) {
  return visibleSignal(host, receiptSelector);
}
function uploadStatus(host: Element | null) {
  const pending = !!visibleSignal(
    host,
    '[role="progressbar"], [aria-busy="true"], .uploading, [class*="upload-progress"], [class*="upload-working"]'
  );
  const rejected = !!visibleSignal(
    host,
    '[role="alert"], .upload-error, [class*="upload-fail"], [class*="upload-error"]'
  );
  return { pending, rejected };
}

export function uploadRequirements(target: Element) {
  const host = target.closest(uploadContainer);
  const description = target
    .getAttribute('aria-describedby')
    ?.split(/\s+/)
    .map((id) => target.ownerDocument.getElementById(id)?.textContent)
    .join(' ');
  const instructions = [target.closest('label')?.textContent, description, host?.textContent]
    .filter(Boolean)
    .join(' ')
    .slice(0, 600);
  const accept =
    target.getAttribute('accept') ||
    target.getAttribute('data-accept') ||
    host?.getAttribute('data-accept') ||
    undefined;
  const bytes = Number(
    target.getAttribute('data-max-size') ||
      target.getAttribute('data-max-file-size') ||
      host?.getAttribute('data-max-size')
  );
  return { accept, maxFileBytes: bytes > 0 ? bytes : sizeLimit(instructions), instructions };
}
function fileRestriction(target: Element, file: File) {
  return incompatibility(file, uploadRequirements(target));
}
export async function attachDropzone(
  zone: Element,
  item: FillPayloadItem,
  host: Element | null
): Promise<{ ok: boolean; reason?: string }> {
  if (!item.file) return { ok: false, reason: 'No saved original document is available.' };
  if (uploadReceipt(host)) return { ok: false, reason: 'An attachment is already present.' };
  const file = new File([decodeBase64(item.file.base64)], item.file.name, {
    type: item.file.mimeType || 'application/octet-stream'
  });
  const restriction = fileRestriction(zone, file);
  if (restriction) return { ok: false, reason: restriction };
  const transfer = new DataTransfer();
  transfer.items.add(file);
  for (const type of ['dragenter', 'dragover', 'drop'])
    zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
  await new Promise((resolve) => setTimeout(resolve, uploadSettleMs));
  const receipt = uploadReceipt(host);
  const { pending, rejected } = uploadStatus(host);
  const ok = !!receipt && !pending && !rejected;
  return {
    ok,
    reason: ok
      ? 'Document attached to the page. Review upload status before submitting.'
      : pending
        ? 'Upload is still in progress. Wait and rescan.'
        : 'The page did not confirm this drop. Upload manually.'
  };
}

export async function attachNativeFile(
  input: HTMLInputElement,
  item: FillPayloadItem
): Promise<{ ok: boolean; reason?: string }> {
  if (!item.file) return { ok: false, reason: 'No saved original document is available.' };
  if (input.disabled || input.matches('[aria-disabled="true"]'))
    return { ok: false, reason: 'The website disabled this file picker.' };
  if (input.files?.length) return { ok: false, reason: 'An attachment is already present.' };
  const container = input.closest(uploadContainer);
  if (uploadReceipt(container)) return { ok: false, reason: 'An attachment is already present.' };
  const bytes = decodeBase64(item.file.base64);
  const file = new File([bytes], item.file.name, { type: item.file.mimeType || 'application/octet-stream' });
  const restriction = fileRestriction(input, file);
  if (restriction) return { ok: false, reason: restriction };
  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
  } catch {
    return {
      ok: false,
      reason: 'This picker blocks automatic attachments. Download the resume and select it on the website.'
    };
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const host = container || input.form || input.parentElement;
  await new Promise((resolve) => setTimeout(resolve, uploadSettleMs));
  const { pending, rejected } = uploadStatus(host);
  const accepted =
    input.isConnected &&
    input.validity.valid &&
    input.getAttribute('aria-invalid') !== 'true' &&
    input.files?.[0]?.name === file.name &&
    input.files[0].size === file.size &&
    !pending &&
    !rejected;
  return {
    ok: !!accepted,
    reason: accepted
      ? 'Document attached to the page. Review upload status before submitting.'
      : pending
        ? 'Upload is still in progress. Wait and rescan.'
        : 'The page did not confirm this attachment. Upload manually.'
  };
}
