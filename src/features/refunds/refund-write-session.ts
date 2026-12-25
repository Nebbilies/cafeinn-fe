/** Refresh follows the write and never delays its result or revives an expired session. */
export async function runScopedRefundWrite<T>(
  current: () => boolean,
  operation: (stillAllowed: () => boolean) => Promise<T>,
  refresh: () => Promise<unknown>,
): Promise<T | undefined> {
  if (!current()) return;
  try {
    const result = await operation(current);
    return current() ? result : undefined;
  } catch (error) {
    if (current()) throw error;
  } finally {
    if (current()) {
      void Promise.resolve().then(() => current() ? refresh() : undefined).catch(() => {
        // Query errors are available to the readers. They do not change the write result.
      });
    }
  }
}
