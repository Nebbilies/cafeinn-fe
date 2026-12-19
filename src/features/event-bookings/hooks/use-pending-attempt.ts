import { useSyncExternalStore } from 'react';
import { readAttempt, subscribeAttempts } from '../api/pending-attempt';

export function usePendingAttempt(key: string) {
  return useSyncExternalStore(subscribeAttempts, () => readAttempt(key), () => null);
}
