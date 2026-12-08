/**
 * Bounded, process-local fixed-window limiter for authentication endpoints.
 * When capacity is exhausted, new address/route buckets fail closed rather
 * than allowing untracked requests or growing memory without a bound.
 */
export function createAuthRateLimiter({ max = 10, windowMs = 900000, maxBuckets = 10000 } = {}) {
  for (const [name, value, minimum] of [['max', max, 1], ['windowMs', windowMs, 1000], ['maxBuckets', maxBuckets, 1]]) {
    if (!Number.isSafeInteger(value) || value < minimum) {
      throw new TypeError(`${name} must be a safe integer >= ${minimum}`);
    }
  }
  const buckets = new Map();
  return {
    check(req, path, timestamp = Date.now()) {
      if (req.method !== 'POST' || !['/auth/login', '/auth/register'].includes(path)) {
        return { allowed: true };
      }
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { allowed: false, status: 503, retryAfter: Math.ceil(windowMs / 1000), error: 'Authentication rate limiter unavailable' };
      }
      const address = req.socket?.remoteAddress || 'unknown';
      const key = `${address}:${path}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        // Reclaim expired windows before allocating a new bucket.
        for (const [bucketKey, value] of buckets) {
          if (timestamp - value.windowStartedAt >= windowMs) buckets.delete(bucketKey);
        }
        if (buckets.size >= maxBuckets) {
          return { allowed: false, status: 503, retryAfter: Math.max(1, Math.ceil(windowMs / 1000)), error: 'Authentication capacity temporarily exhausted' };
        }
        bucket = { windowStartedAt: timestamp, count: 0 };
        buckets.set(key, bucket);
      } else if (timestamp - bucket.windowStartedAt >= windowMs) {
        bucket.windowStartedAt = timestamp;
        bucket.count = 0;
      }
      bucket.count += 1;
      if (bucket.count <= max) return { allowed: true };
      return {
        allowed: false,
        status: 429,
        retryAfter: Math.max(1, Math.ceil((bucket.windowStartedAt + windowMs - timestamp) / 1000)),
        error: 'Too many authentication requests; try again later',
      };
    },
    get bucketCount() { return buckets.size; },
  };
}
