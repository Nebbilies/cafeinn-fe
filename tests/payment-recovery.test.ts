import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchCash, recoverCash } from '../src/features/payments/payment-recovery.ts';

const attempt = {
  orderId: 21,
  shiftId: 4,
  body: { requestKey: 'original', amount: 100, cashTendered: 150, allocations: [{ orderId: 21, amount: 100 }] },
};

test('reads the order, checks the original shift and submits the original body', async () => {
  const steps: string[] = [];
  const result = await recoverCash(attempt, {
    reread: async () => { steps.push('read'); },
    send: (cashAttempt) => dispatchCash(cashAttempt, {
      canSend: () => true,
      readShiftId: async () => { steps.push('shift'); return 4; },
      send: async (orderId, body) => {
        steps.push('send');
        assert.equal(orderId, attempt.orderId);
        assert.equal(body, attempt.body);
        return { transaction: { receivedInShiftId: 5 } };
      },
    }),
  });
  assert.deepEqual(steps, ['read', 'shift', 'send']);
  assert.equal(result?.shiftChanged, true);
});

test('does not send when the original shift cannot be verified', async () => {
  for (const shiftId of [null, 5, new Error('offline')]) {
    const result = await dispatchCash(attempt, {
      canSend: () => true,
      readShiftId: async () => {
        if (shiftId instanceof Error) throw shiftId;
        return shiftId;
      },
      send: async () => { throw new Error('unexpected collection'); },
    });
    assert.equal(result, null);
  }
});

test('does not dispatch after going offline before or during the shift read', async () => {
  for (const startsOnline of [false, true]) {
    let online = startsOnline;
    let reads = 0;
    const result = await dispatchCash(attempt, {
      canSend: () => online,
      readShiftId: async () => { reads++; online = false; return attempt.shiftId; },
      send: async () => { throw new Error('unexpected collection'); },
    });
    assert.equal(reads, Number(startsOnline));
    assert.equal(result, null);
  }
});
