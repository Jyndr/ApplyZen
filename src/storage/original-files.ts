// Original files live outside chrome.storage's JSON quota. No network access.
const database = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('applypilot-files', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('resumes');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
async function operation<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('resumes', mode);
      const request = run(tx.objectStore('resumes'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || Error('File storage aborted'));
    });
  } finally {
    db.close();
  }
}
export const saveOriginal = (id: string, file: File) => operation('readwrite', (s) => s.put(file, id));
export const getOriginal = (id: string) => operation<File | undefined>('readonly', (s) => s.get(id));
export const deleteOriginal = (id: string) => operation('readwrite', (s) => s.delete(id));
export const clearOriginals = () => operation('readwrite', (s) => s.clear());
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
