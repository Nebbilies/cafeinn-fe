'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  checkInOptions, checkoutOptions, extendOptions, moveOptions, readyOptions, walkInOptions,
} from '../api/room-rental-mutations.queries';

export function useCheckInRoomBooking() {
  return useMutation(checkInOptions(useQueryClient()));
}

export function useWalkInRoomRental() {
  return useMutation(walkInOptions(useQueryClient()));
}

export function useExtendRoomRental() {
  return useMutation(extendOptions(useQueryClient()));
}

export function useMoveRoomRental() {
  return useMutation(moveOptions(useQueryClient()));
}

export function useCheckOutRoomRental() {
  return useMutation(checkoutOptions(useQueryClient()));
}

export function useConfirmRoomReady() {
  return useMutation(readyOptions(useQueryClient()));
}
