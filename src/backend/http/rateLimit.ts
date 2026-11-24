export const createRateLimiter = (windowMs: number, maxAttempts: number, maxKeys: number) => {
  const attempts = new Map<string, number[]>();
  return {
    isLimited(key: string) {
      const now = Date.now();
      const hits = (attempts.get(key) || []).filter(time => now - time < windowMs);
      if (!attempts.has(key) && attempts.size >= maxKeys) {
        for (const [entryKey, times] of attempts) {
          if (times.every(time => now - time >= windowMs)) attempts.delete(entryKey);
        }
        if (attempts.size >= maxKeys) {
          let oldestKey: string | undefined;
          let oldestTime = Infinity;
          for (const [entryKey, times] of attempts) {
            if (times[0]! < oldestTime) { oldestKey = entryKey; oldestTime = times[0]!; }
          }
          if (oldestKey !== undefined) attempts.delete(oldestKey);
        }
      }
      const limited = hits.length >= maxAttempts;
      if (!limited) hits.push(now);
      attempts.set(key, hits);
      return limited;
    },
    clear(key: string) { attempts.delete(key); }
  };
};
