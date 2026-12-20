'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  approveRefundMutation, createRefundMutation, executeRefundMutation, recordRefundResultMutation, rejectRefundMutation, withdrawRefundMutation,
} from '../api/refunds.queries';

// No optimistic update and no automatic retry. The caller keeps one request id per user action and
// a synchronous ref guard against double clicks (BL-060); a late answer after logout writes nothing.

/** POST /refund-requests */
export function useCreateRefund() {
  return useMutation(createRefundMutation(useQueryClient()));
}

/** POST /refund-requests/:id/approve */
export function useApproveRefund() {
  return useMutation(approveRefundMutation(useQueryClient()));
}

/** POST /refund-requests/:id/reject */
export function useRejectRefund() {
  return useMutation(rejectRefundMutation(useQueryClient()));
}

/** POST /refund-requests/:id/withdraw */
export function useWithdrawRefund() {
  return useMutation(withdrawRefundMutation(useQueryClient()));
}

/** POST /refund-requests/:id/execute */
export function useExecuteRefund() {
  return useMutation(executeRefundMutation(useQueryClient()));
}

/** POST /refund-requests/:id/result */
export function useRecordRefundResult() {
  return useMutation(recordRefundResultMutation(useQueryClient()));
}
