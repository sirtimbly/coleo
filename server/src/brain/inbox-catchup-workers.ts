function checkConcurrency(concurrency: number): void {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) {
    throw new Error("Catch-up concurrency must be between 1 and 8");
  }
}

/** Bounded parallel work with stable output order. Drain in-flight requests on
 * failure before releasing the job's lock; do not keep scheduling queued work.
 */
export async function mapCatchupWork<T, R>(items: readonly T[], concurrency: number,
  operation: (item: T, index: number) => Promise<R>): Promise<R[]> {
  checkConcurrency(concurrency);
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  let failure: unknown;
  const worker = async () => {
    while (!failed) {
      const index = next++;
      if (index >= items.length) return;
      try { results[index] = await operation(items[index]!, index); }
      catch (error) { if (!failed) failure = error; failed = true; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  if (failed) throw failure;
  return results;
}

/** Share the same request slots across nested thread and evidence workers. */
export function limitCatchupRequests(concurrency: number): <T>(operation: () => Promise<T>) => Promise<T> {
  checkConcurrency(concurrency);
  let available = concurrency;
  const waiting: Array<() => void> = [];
  let failed = false;
  let failure: unknown;
  return async operation => {
    if (failed) throw failure;
    if (available) available--;
    else await new Promise<void>(resolve => waiting.push(resolve));
    try {
      if (failed) throw failure;
      return await operation();
    } catch (error) {
      if (!failed) { failure = error; failed = true; }
      throw error;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else available++;
    }
  };
}
