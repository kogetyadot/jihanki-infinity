export type SeededRandom = (() => number) & {
  range: (min: number, max: number) => number;
  int: (min: number, maxInclusive: number) => number;
  pick: <T>(arr: readonly T[]) => T;
};

export function createSeededRandom(seed = 42): SeededRandom {
  let state = seed >>> 0 || 1;
  const next = (() => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as SeededRandom;

  next.range = (min: number, max: number) => min + (max - min) * next();
  next.int = (min: number, maxInclusive: number) =>
    Math.floor(min + (maxInclusive - min + 1) * next());
  next.pick = <T>(arr: readonly T[]): T =>
    arr[Math.min(arr.length - 1, Math.floor(next() * arr.length))];

  return next;
}
