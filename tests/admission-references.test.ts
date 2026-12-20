import assert from 'node:assert/strict';
import test from 'node:test';
import {
  admissionReferences,
  hasAdmissionReference,
  subscribeAdmissionReferences,
  updateAdmissionReference,
} from '../src/features/event-check-in/admission-references.ts';

test('a replacement tab can reconcile one check-in by reference without inheriting a request', context => {
  const entries = new Map<string, string>();
  function openTab() {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), {
      localStorage: {
        key: (index: number) => [...entries.keys()][index] ?? null,
        get length() { return entries.size; },
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => entries.set(key, value),
        removeItem: (key: string) => entries.delete(key),
      },
    }) });
  }
  openTab();
  context.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  updateAdmissionReference(1, first, true);
  updateAdmissionReference(1, second, true);
  updateAdmissionReference(12, first, true);
  openTab();
  assert.deepEqual(new Set(admissionReferences(1).split(',')), new Set([first, second]));
  assert.deepEqual([...entries.values()], ['1', '1', '1']);
  updateAdmissionReference(1, first, false);
  assert.equal(admissionReferences(1), second);
  assert.equal(admissionReferences(12), first);
  assert.equal(admissionReferences(2), '');
  assert.equal(hasAdmissionReference(1, first), false);
  assert.equal(hasAdmissionReference(1, second), true);

  let notified = 0;
  const stop = subscribeAdmissionReferences(() => { notified += 1; });
  entries.delete(`cafeinn.admission.reference.1.${second}`);
  window.dispatchEvent(new Event('storage'));
  stop();
  assert.equal(notified, 1);
  assert.equal(hasAdmissionReference(1, second), false);

  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    get localStorage() { throw new Error('Storage disabled'); },
  } });
  assert.equal(hasAdmissionReference(1, second), null);
});
