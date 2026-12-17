'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { scheduleSlotSchema, scheduleVersionSchema, snapshotSchema } from '../schemas/schedule.schema';
import type { ScheduleDraft } from '../schemas/schedule-draft';
import { copyRecovery, holdRecovery, readRecoveries, removeInactiveRecovery, removeRecovery, writeRecovery } from '../api/draft-recovery.store';

const coverReplacement = z.looseObject({
  image: z.instanceof(File),
  snapshot: z.looseObject({ program: z.looseObject({}) }),
});

const storedDraft = z.object({
  owner: z.number().int(), generation: z.string(), programId: z.number().int(),
  stamp: z.string().optional(),
  draft: z.preprocess(value => {
    const replacement = coverReplacement.safeParse(value);
    if (!replacement.success) return value;
    const { snapshot } = replacement.data;
    // Older clients kept the previous URL even when a file replaced the cover.
    return { ...replacement.data, snapshot: { ...snapshot, program: { ...snapshot.program, coverImageUrl: null } } };
  }, z.object({
    base: scheduleVersionSchema, snapshot: snapshotSchema.nullable(),
    slots: z.array(scheduleSlotSchema.omit({ id: true }).extend({ id: z.number().int().positive().optional(), rowKey: z.string() })),
    image: z.instanceof(File).nullable().optional(),
  })),
});

type Recovery = { key: string; stamp?: string; draft: ScheduleDraft };
type Operation =
  | { kind: 'read' }
  | { kind: 'write'; draft: ScheduleDraft }
  | { kind: 'clear'; onDone?: (sourceRetained: boolean) => void }
  | { kind: 'discard'; onDone: (sourceRetained: boolean) => void };

export function useDraftRecovery(owner: number, generation: string, programId: string) {
  const prefix = `${owner}:${programId}`;
  const [key] = useState(() => `${prefix}:${crypto.randomUUID()}`);
  const [draft, setDraftState] = useState<ScheduleDraft | null>(null);
  const [{ recoveries, unreadableRecovery }, setRecoveryRead] = useState<{
    recoveries: Recovery[]; unreadableRecovery: boolean;
  }>({ recoveries: [], unreadableRecovery: false });
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(true);
  const [error, setError] = useState(false);
  const [discardPending, setDiscardPending] = useState(false);
  const [restorePending, setRestorePending] = useState(false);
  const mounted = useRef(false);
  const queue = useRef(Promise.resolve());
  const sequence = useRef(0);
  const lastStamp = useRef<string | undefined>(undefined);
  const source = useRef<Recovery | null>(null);
  const operation = useRef<Operation>({ kind: 'read' });
  const read = useCallback(async () => {
    const rows = await readRecoveries(prefix);
    const recoveries: Recovery[] = [];
    for (const { key, value } of rows) {
      const parsed = storedDraft.safeParse(value);
      if (!parsed.success || parsed.data.owner !== owner || String(parsed.data.programId) !== programId) continue;
      recoveries.push({ key, stamp: parsed.data.stamp, draft: parsed.data.draft });
    }
    return { recoveries, unreadableRecovery: recoveries.length !== rows.length };
  }, [owner, prefix, programId]);

  const run = useCallback((next: Operation) => {
    operation.current = next;
    const current = ++sequence.current;
    setSaved(false);
    setError(false);
    let sourceRetained = false;
    if (next.kind === 'read') setLoading(true);
    const task = queue.current.catch(() => undefined).then(async () => {
      if (next.kind === 'read') {
        const recovered = await read();
        if (sequence.current === current) setRecoveryRead(recovered);
      } else if (next.kind === 'write') {
        const stamp = crypto.randomUUID();
        const record = source.current;
        const value = storedDraft.parse({ owner, generation, programId: Number(programId), stamp, draft: next.draft });
        if (record && !lastStamp.current) {
          if (!(await copyRecovery(record, key, value))) {
            const recovered = await read();
            if (sequence.current === current) {
              source.current = null;
              setRestorePending(false);
              setDraftState(null);
              setRecoveryRead(recovered);
              operation.current = { kind: 'read' };
            }
            return;
          }
        } else await writeRecovery(key, value);
        lastStamp.current = stamp;
        setRestorePending(false);
        if (record && await removeInactiveRecovery(record.key, record.stamp)) source.current = null;
      } else {
        const record = source.current;
        if (record) {
          sourceRetained = !(await removeInactiveRecovery(record.key, record.stamp));
        }
        if (lastStamp.current) {
          await removeRecovery(key, lastStamp.current);
          lastStamp.current = undefined;
        }
        source.current = null;
      }
    });
    queue.current = task;
    void task.then(() => {
      if (!mounted.current) return;
      if (next.kind === 'clear') next.onDone?.(sourceRetained);
      if (sequence.current !== current) return;
      setSaved(true);
      setLoading(false);
      if (next.kind === 'clear' || next.kind === 'discard') setRestorePending(false);
      if (next.kind === 'discard') {
        operation.current = { kind: 'clear' };
        setDraftState(null);
        setDiscardPending(false);
        next.onDone(sourceRetained);
      }
    }, () => {
      if (mounted.current && sequence.current === current) {
        setError(true);
        setLoading(false);
      }
    });
  }, [generation, key, owner, programId, read]);

  useEffect(() => {
    mounted.current = true;
    const release = holdRecovery(key);
    return () => {
      mounted.current = false;
      release();
    };
  }, [key]);

  useEffect(() => {
    let alive = true;
    queue.current = read().then(rows => {
      if (alive) { setRecoveryRead(rows); setLoading(false); }
    }, () => { if (alive) { setError(true); setLoading(false); } });
    return () => { alive = false; };
  }, [read]);

  const setDraft = (next: ScheduleDraft | null, onCleared?: (sourceRetained: boolean) => void) => {
    if (operation.current.kind === 'discard' || (next && source.current && !lastStamp.current)) return;
    setDraftState(next);
    run(next ? { kind: 'write', draft: next } : { kind: 'clear', onDone: onCleared });
  };
  const restore = (record: Recovery) => {
    if (operation.current.kind === 'discard') return;
    source.current = record;
    setRestorePending(true);
    setRecoveryRead(current => ({ ...current, recoveries: [] }));
    setDraftState(record.draft);
    run({ kind: 'write', draft: record.draft });
  };
  const discard = (onDone: (sourceRetained: boolean) => void) => {
    if (operation.current.kind === 'discard') return;
    setDiscardPending(true);
    run({ kind: 'discard', onDone });
  };
  const retry = () => run(operation.current);
  return { draft, setDraft, recoveries, unreadableRecovery, restore, restorePending, retry, discard, discardPending, loading, saved, error };
}
