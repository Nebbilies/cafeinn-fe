'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { scheduleSlotSchema, scheduleVersionSchema, snapshotSchema } from '../schemas/schedule.schema';
import type { ScheduleDraft } from '../schemas/schedule-draft';
import { holdRecovery, readRecoveries, removeInactiveRecovery, removeRecovery, writeRecovery } from '../api/draft-recovery.store';

const storedDraft = z.object({
  owner: z.number().int(), generation: z.string(), programId: z.number().int(),
  stamp: z.string().optional(),
  draft: z.object({
    base: scheduleVersionSchema, snapshot: snapshotSchema.nullable(),
    slots: z.array(scheduleSlotSchema.omit({ id: true }).extend({ id: z.number().int().positive().optional(), rowKey: z.string() })),
    image: z.custom<File | null>(value => value === null || value instanceof File).optional(),
  }),
});

type Recovery = { key: string; stamp?: string; draft: ScheduleDraft };
type Operation = { kind: 'read' } | { kind: 'write'; draft: ScheduleDraft } | { kind: 'clear' };

export function useDraftRecovery(owner: number, generation: string, programId: string) {
  const prefix = `${owner}:${programId}`;
  const [key] = useState(() => `${prefix}:${crypto.randomUUID()}`);
  const [draft, setDraftState] = useState<ScheduleDraft | null>(null);
  const [recoveries, setRecoveries] = useState<Recovery[]>([]);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const sequence = useRef(0);
  const lastStamp = useRef<string | undefined>(undefined);
  const source = useRef<Recovery | null>(null);
  const operation = useRef<Operation>({ kind: 'read' });
  const read = useCallback(async () => (await readRecoveries(prefix)).map(({ key, value }) => {
    const parsed = storedDraft.parse(value);
    if (parsed.owner !== owner || String(parsed.programId) !== programId) throw new Error('Invalid draft owner');
    return { key, stamp: parsed.stamp, draft: parsed.draft };
  }), [owner, prefix, programId]);

  const run = useCallback((next: Operation) => {
    operation.current = next;
    const current = ++sequence.current;
    setSaved(false);
    if (next.kind !== 'write') setLoading(true);
    queue.current = queue.current.catch(() => undefined).then(async () => {
      if (next.kind === 'read') {
        const recovered = await read();
        if (sequence.current === current) setRecoveries(recovered);
      } else if (next.kind === 'write') {
        const stamp = crypto.randomUUID();
        await writeRecovery(key, { owner, generation, programId: Number(programId), stamp, draft: next.draft });
        lastStamp.current = stamp;
        if (source.current) {
          if (await removeInactiveRecovery(source.current.key, source.current.stamp)) source.current = null;
        }
      } else {
        if (lastStamp.current) {
          await removeRecovery(key, lastStamp.current);
          lastStamp.current = undefined;
        }
        if (source.current) {
          if (!await removeInactiveRecovery(source.current.key, source.current.stamp)) {
            throw new Error('Recovery source is still active or cannot be locked');
          }
          source.current = null;
        }
      }
    });
    return queue.current.then(() => {
      if (sequence.current !== current) return false;
      if (next.kind === 'clear') setDraftState(null);
      setSaved(true); setError(false); setLoading(false);
      return true;
    }, () => {
      if (sequence.current === current) { setError(true); setLoading(false); }
      return false;
    });
  }, [generation, key, owner, programId, read]);

  useEffect(() => holdRecovery(key), [key]);

  useEffect(() => {
    let alive = true;
    queue.current = read().then(rows => {
      if (alive) { setRecoveries(rows); setLoading(false); }
    }, () => { if (alive) { setError(true); setLoading(false); } });
    return () => { alive = false; };
  }, [read]);

  const setDraft = (next: ScheduleDraft | null) => {
    if (next) setDraftState(next);
    return run(next ? { kind: 'write', draft: next } : { kind: 'clear' });
  };
  const restore = (record: Recovery) => {
    source.current = record;
    setRecoveries([]);
    setDraft(record.draft);
  };
  const retry = () => run(operation.current);
  return { draft, setDraft, recoveries, restore, retry, loading, saved, error };
}
