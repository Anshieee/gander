/** Waits for something that may never end, at most `limit` milliseconds. false: it did not end. */
export async function endsSoon(work: Promise<unknown>, limit: number): Promise<boolean> {
  const late = Promise.withResolvers<false>();
  const timer = setTimeout(() => late.resolve(false), limit); // unlike the one of a sleep, it does not keep gander alive
  try {
    return await Promise.race([work.then(() => true), late.promise]);
  } finally {
    clearTimeout(timer);
  }
}
