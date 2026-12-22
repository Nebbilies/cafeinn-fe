// Public query keys for consumers that do not import the shifts UI.
const all = ['private', 'cashier-shifts'] as const;

export const shiftKeys = {
  all,
  openingPreview: [...all, 'opening-preview'] as const,
  closingPreview: (shiftId: number) => [...all, 'closing-preview', shiftId] as const,
  latestClosed: [...all, 'latest-closed'] as const,
};
