import assert from 'node:assert/strict';
import test from 'node:test';
import { shiftKeys } from '../src/features/shifts/shift-keys.ts';

test('live current shift and handover reads are isolated per staff session', () => {
  assert.notDeepEqual(shiftKeys.current('first'), shiftKeys.current('second'));
  assert.notDeepEqual(shiftKeys.current('first'), shiftKeys.handover('first'));
  assert.deepEqual(shiftKeys.current('first').slice(0, -1), shiftKeys.live('first'));
  assert.deepEqual(shiftKeys.live('first').slice(0, 2), shiftKeys.all);
});
