// Public query keys for consumers that do not import the shifts UI.
const all = ['private', 'cashier-shifts'] as const;

export const shiftKeys = {
  all,
  live: (generation: string) => [...all, 'live', generation] as const,
  current: (generation: string) => [...all, 'live', generation, 'current'] as const,
  handover: (generation: string) => [...all, 'live', generation, 'handover-preview'] as const,
  openingPreview: [...all, 'opening-preview'] as const,
  closingPreview: (shiftId: number) => [...all, 'closing-preview', shiftId] as const,
  latestClosed: [...all, 'latest-closed'] as const,
};
