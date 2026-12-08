/** Small deterministic PRNG. Persist the seed/state externally if a run must be replayed. */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    // Mulberry32: deterministic for a given 32-bit seed.
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  intInclusive(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError("Expected integer bounds with max >= min");
    }
    return min + Math.floor(this.next() * (max - min + 1));
  }
}

export type RandomIntInclusive = (min: number, max: number) => number;
