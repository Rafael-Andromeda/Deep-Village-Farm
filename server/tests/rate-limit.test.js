import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthRateLimiter } from '../src/auth/rate-limit.js';

const request = (address, method = 'POST') => ({ method, socket: { remoteAddress: address } });

test('auth limiter enforces separate fixed windows per address and route', () => {
  const limiter = createAuthRateLimiter({ max: 2, windowMs: 1000, maxBuckets: 4 });
  assert.equal(limiter.check(request('127.0.0.1'), '/auth/login', 10000).allowed, true);
  assert.equal(limiter.check(request('127.0.0.1'), '/auth/login', 10001).allowed, true);
  const limited = limiter.check(request('127.0.0.1'), '/auth/login', 10002);
  assert.equal(limited.status, 429);
  assert.equal(limited.retryAfter, 1);
  assert.equal(limiter.check(request('127.0.0.1'), '/auth/register', 10002).allowed, true);
  assert.equal(limiter.check(request('127.0.0.2'), '/auth/login', 10002).allowed, true);
  assert.equal(limiter.check(request('127.0.0.1', 'GET'), '/auth/login', 10002).allowed, true);
});

test('auth limiter bounds memory and fails closed when bucket capacity is exhausted', () => {
  const limiter = createAuthRateLimiter({ max: 10, windowMs: 5000, maxBuckets: 2 });
  assert.equal(limiter.check(request('10.0.0.1'), '/auth/login', 10000).allowed, true);
  assert.equal(limiter.check(request('10.0.0.2'), '/auth/login', 10000).allowed, true);
  const overflow = limiter.check(request('10.0.0.3'), '/auth/login', 10000);
  assert.equal(overflow.allowed, false);
  assert.equal(overflow.status, 503);
  assert.equal(limiter.bucketCount, 2);
  // Expired buckets are reclaimed before a new identity is admitted.
  assert.equal(limiter.check(request('10.0.0.3'), '/auth/login', 15000).allowed, true);
  assert.equal(limiter.bucketCount, 1);
});

test('auth limiter rejects unsafe configuration instead of silently disabling protection', () => {
  assert.throws(() => createAuthRateLimiter({ max: 0 }), /max must be/);
  assert.throws(() => createAuthRateLimiter({ windowMs: NaN }), /windowMs must be/);
  assert.throws(() => createAuthRateLimiter({ maxBuckets: -1 }), /maxBuckets must be/);
});
