import type { FillPayloadItem, UploadStage } from '../core/answers/answer-resolver';
import { incompatibility, sizeLimit } from '../features/resume/resume-selection';
function decodeBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export const uploadContainer =
  '[role="listitem"], [data-question-id], .question-card, .form-field, .form-group, [data-dropzone], .dropzone, [class*="file-upload"], [class*="upload-wrapper"], [class*="uploader"], [class*="upload-box"], fieldset';
const receiptSelector =
  '[data-uploaded-file], .uploaded-file, [class*="upload-success"], [data-file-name], .file-name, [class*="attachment-name"], [class*="file-chip"]';

const uploadSettleMs = 500;

function visibleSignal(host: Element | null, selector: string) {
  return [...(host?.querySelectorAll(selector) || [])].find((el) => {
    if (el.closest('[hidden],[aria-hidden="true"]') || !el.getClientRects().length) return false;
    if (el.getAttribute('role') === 'alert' && !el.textContent?.trim()) return false;
    return getComputedStyle(el).visibility !== 'hidden';
  });
}

export function uploadReceipt(host: Element | null, expectedFileName?: string) {
  const explicit = visibleSignal(host, receiptSelector);
  if (!explicit) return undefined;
  const name = (explicit.getAttribute('data-file-name') || explicit.getAttribute('data-uploaded-file') || explicit.textContent || '').trim();
  if (!name) return undefined;
  return !expectedFileName || name.toLowerCase().includes(expectedFileName.toLowerCase()) ? explicit : undefined;
}
export function uploadHost(target: Element) {
  const host = target.closest(uploadContainer) || target.parentElement;
  if (host && host.querySelectorAll('input[type=file]').length <= 1) return host;
  const parent = target.parentElement;
  return parent && parent !== target.ownerDocument.body && parent.querySelectorAll('input[type=file]').length === 1
    ? parent
    : null;
}
export function observedUpload(target: Element) {
  const host = uploadHost(target);
  const file = target instanceof HTMLInputElement ? target.files?.[0] : undefined;
  const { pending, rejected } = uploadStatus(host);
  if (rejected) return 'rejected' as const;
  if (pending) return 'uploading' as const;
  if (uploadReceipt(host, file?.name)) return 'upload-completed' as const;
  if (file) return 'attached-to-page' as const;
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
): Promise<{ ok: boolean; reason?: string; uploadStage?: UploadStage }> {
  if (!item.file) return { ok: false, uploadStage: 'manual-required', reason: 'No saved original document is available.' };
  if (uploadReceipt(host)) return { ok: false, uploadStage: 'upload-completed', reason: 'An attachment is already present.' };
  const file = new File([decodeBase64(item.file.base64)], item.file.name, {
    type: item.file.mimeType || 'application/octet-stream'
  });
  const restriction = fileRestriction(zone, file);
  if (restriction) return { ok: false, uploadStage: 'manual-required', reason: restriction };
  const transfer = new DataTransfer();
  transfer.items.add(file);
  for (const type of ['dragenter', 'dragover', 'drop'])
    zone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
  await new Promise((resolve) => setTimeout(resolve, uploadSettleMs));
  const receipt = uploadReceipt(host, file.name);
  const { pending, rejected } = uploadStatus(host);
  const ok = !!receipt && !pending && !rejected;
  return {
    ok,
    uploadStage: rejected ? 'rejected' : ok ? 'upload-completed' : pending ? 'uploading' : 'manual-required',
    reason: rejected ? 'The website rejected the file. Check its upload requirements.' : ok
      ? 'Upload completed — website displayed the attached filename.'
      : pending
        ? 'Upload is still in progress. Wait and rescan.'
        : 'The page did not confirm this drop. Upload manually.'
  };
}

export async function attachNativeFile(
  input: HTMLInputElement,
  item: FillPayloadItem
): Promise<{ ok: boolean; reason?: string; uploadStage?: UploadStage }> {
  if (!item.file) return { ok: false, uploadStage: 'manual-required', reason: 'No saved original document is available.' };
  if (input.disabled || input.matches('[aria-disabled="true"]'))
    return { ok: false, uploadStage: 'manual-required', reason: 'The website disabled this file picker.' };
  if (input.files?.length) return { ok: false, uploadStage: 'attached-to-page', reason: 'An attachment is already present.' };
  const container = uploadHost(input);
  if (uploadReceipt(container)) return { ok: false, uploadStage: 'upload-completed', reason: 'An attachment is already present.' };
  const bytes = decodeBase64(item.file.base64);
  const file = new File([bytes], item.file.name, { type: item.file.mimeType || 'application/octet-stream' });
  const restriction = fileRestriction(input, file);
  if (restriction) return { ok: false, uploadStage: 'manual-required', reason: restriction };
  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
  } catch {
    return {
      ok: false,
      uploadStage: 'manual-required',
      reason: 'This picker blocks automatic attachments. Download the resume and select it on the website.'
    };
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const host = container;
  await new Promise((resolve) => setTimeout(resolve, uploadSettleMs));
  const { pending, rejected } = uploadStatus(host);
  const hasFile =
    input.isConnected &&
    input.files?.[0]?.name === file.name &&
    input.files[0].size === file.size;
  const accepted =
    hasFile &&
    input.validity.valid &&
    input.getAttribute('aria-invalid') !== 'true' &&
    !pending &&
    !rejected;
  const receipt = !pending && !rejected ? uploadReceipt(host, file.name) : undefined;
  const uploadStage: UploadStage = rejected ? 'rejected' : receipt
    ? 'upload-completed'
    : accepted
      ? 'attached-to-page'
      : pending
        ? 'uploading'
        : hasFile
          ? 'attached-to-page'
          : 'manual-required';
  return {
    ok: !!receipt || accepted,
    uploadStage,
    reason: rejected ? 'The website rejected the file. Check its upload requirements.' : receipt
      ? 'Upload completed — website displayed confirmation for this file.'
      : accepted
        ? 'File selected on the page. The website has not confirmed the upload.'
        : pending
          ? 'Upload is still in progress. Wait and rescan.'
          : 'The page did not confirm this attachment. Upload manually.'
  };
}
