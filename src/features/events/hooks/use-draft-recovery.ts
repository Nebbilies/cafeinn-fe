'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { scheduleSlotSchema, scheduleVersionSchema, snapshotSchema } from '../schemas/schedule.schema';
import type { ScheduleDraft } from '../schemas/schedule-draft';

const storedDraft = z.object({
  owner: z.number().int(), generation: z.string(), programId: z.number().int(),
  draft: z.object({
    base: scheduleVersionSchema, snapshot: snapshotSchema.nullable(),
    slots: z.array(scheduleSlotSchema.omit({ id: true }).extend({ id: z.number().int().positive().optional(), rowKey: z.string() })),
    image: z.custom<File | null>(value => value === null || value instanceof File).optional(),
  }),
});

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cafeinn-event-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Draft storage blocked'));
  });
}

async function access(key: string, value?: unknown, remove = false): Promise<unknown> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('drafts', value !== undefined || remove ? 'readwrite' : 'readonly');
      const store = tx.objectStore('drafts');
      const request = remove ? store.delete(key) : value !== undefined ? store.put(value, key) : store.get(key);
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export function useDraftRecovery(owner: number, generation: string, programId: string) {
  const key = `${owner}:${programId}`;
  const [draft, setDraftState] = useState<ScheduleDraft | null>(null);
  const [recovery, setRecovery] = useState<ScheduleDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const sequence = useRef(0);

  useEffect(() => {
    let alive = true;
    access(key).then(value => {
      if (!alive) return;
      if (value !== undefined) {
        const parsed = storedDraft.safeParse(value);
        if (!parsed.success || parsed.data.owner !== owner || String(parsed.data.programId) !== programId) {
          setError(true);
        } else setRecovery(parsed.data.draft);
      }
      setLoading(false);
    }).catch(() => { if (alive) { setError(true); setLoading(false); } });
    return () => { alive = false; };
  }, [key, owner, programId]);

  const setDraft = useCallback((next: ScheduleDraft | null) => {
    setDraftState(next);
    setRecovery(null);
    setSaved(false);
    const current = ++sequence.current;
    queue.current = queue.current.catch(() => undefined).then(() => next
      ? access(key, { owner, generation, programId: Number(programId), draft: next })
      : access(key, undefined, true));
    void queue.current.then(() => {
      if (sequence.current === current) { setSaved(true); setError(false); }
    }, () => { if (sequence.current === current) setError(true); });
  }, [generation, key, owner, programId]);

  return { draft, setDraft, recovery, loading, saved, error };
}
