import type { ProviderId } from './types';

export type StoredEncryptedKey = { salt: string; iv: string; ciphertext: string };
export type StoredAiConfig =
  | {
      provider: ProviderId;
      model: string;
      revision: string;
      apiKey: string;
      encryptedKey?: never;
    }
  | {
      provider: ProviderId;
      model: string;
      revision: string;
      encryptedKey: StoredEncryptedKey;
      apiKey?: never;
    };
const encoder = new TextEncoder(),
  decoder = new TextDecoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
async function derived(secret: string, salt: Uint8Array) {
  if (secret.length < 12) throw Error('Use an unlock secret of at least 12 characters.');
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: Uint8Array.from(salt), iterations: 310000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
export async function sealKey(key: string, secret: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await derived(secret, salt), encoder.encode(key))
  );
  return { salt: b64(salt), iv: b64(iv), ciphertext: b64(cipher) };
}
export async function openKey(encrypted: StoredEncryptedKey, secret: string) {
  if (typeof secret !== 'string' || secret.length < 12)
    throw Error('Enter the unlock secret you chose when saving this key (at least 12 characters).');
  try {
    return decoder.decode(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(encrypted.iv) },
        await derived(secret, unb64(encrypted.salt)),
        unb64(encrypted.ciphertext)
      )
    );
  } catch {
    throw Error('Unlock secret is incorrect or the credential is damaged.');
  }
}
