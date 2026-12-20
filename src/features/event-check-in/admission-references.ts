import { z } from 'zod';

export const admissionReference = z.uuid();
const changeEvent = 'cafeinn:admission-reference';
const prefix = (programId: number) => 'cafeinn.admission.reference.' + programId + '.';

// The device keeps only unresolved operation IDs. Receipt and request data stay behind staff access.
export function updateAdmissionReference(programId: number, operationId: string, pending: boolean) {
  const key = prefix(programId) + operationId;
  try {
    if (pending) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
    window.dispatchEvent(new CustomEvent(changeEvent, { detail: { key, pending } }));
  } catch {
    // With browser storage disabled, the reference shown at confirmation can still be looked up.
  }
}

export function subscribeReconciledAdmissionReference(programId: number, operationId: string, listener: () => void) {
  const key = prefix(programId) + operationId;
  function onStorage(event: StorageEvent) {
    if (event.key === key && event.oldValue === '1' && event.newValue === null) listener();
  }
  function onChange(event: Event) {
    if (event instanceof CustomEvent && event.detail?.key === key && event.detail.pending === false) listener();
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener(changeEvent, onChange);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(changeEvent, onChange);
  };
}

export function hasAdmissionReference(programId: number, operationId: string): boolean | null {
  try {
    return window.localStorage.getItem(prefix(programId) + operationId) === '1';
  } catch {
    return null;
  }
}

export function admissionReferences(programId: number) {
  const start = prefix(programId);
  const ids: string[] = [];
  try {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(start)) {
        const id = key.slice(start.length);
        if (admissionReference.safeParse(id).success) ids.push(id);
      }
    }
  } catch {
    return '';
  }
  return ids.sort((a, b) => a.localeCompare(b)).join(',');
}

export function subscribeAdmissionReferences(listener: () => void) {
  window.addEventListener('storage', listener);
  window.addEventListener(changeEvent, listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener(changeEvent, listener);
  };
}
