import type { SimParams, Sources, TimeDistribution } from './types.ts';

export type Random = () => number;

function splitmix32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t ^= t >>> 15;
    t = Math.imul(t, 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
}

/** Derives a new seed, so that neighbouring seeds give unrelated streams. */
export function deriveSeed(seed: number, index: number): number {
  return splitmix32(splitmix32(seed)() ^ Math.imul(index + 1, 0x9e3779b1))();
}

/** sfc32 generator: uniform numbers in [0, 1). */
export function createRandom(seed: number): Random {
  const mix = splitmix32(seed);
  let a = mix() | 0;
  let b = mix() | 0;
  let c = mix() | 0;
  let d = 1;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

export function sampleExponential(random: Random, mean: number): number {
  return -mean * Math.log(1 - random());
}

/** Always uses two uniform numbers, so trip j gets the same draws in every scenario. */
export function sampleLognormal(random: Random, { mean, cv }: TimeDistribution): number {
  const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const variance = Math.log(1 + cv * cv);
  return mean * Math.exp(Math.sqrt(variance) * normal - variance / 2);
}

const STREAM = { arrivals: 0, thinning: 1, loading: 2, route: 3 } as const;

/** Independent streams per process: changing docks or trucks never changes the demand. */
export function createRandomSources(params: SimParams, seed: number): Sources {
  const arrivals = createRandom(deriveSeed(seed, STREAM.arrivals));
  const thinning = createRandom(deriveSeed(seed, STREAM.thinning));
  const loading = createRandom(deriveSeed(seed, STREAM.loading));
  const route = createRandom(deriveSeed(seed, STREAM.route));

  const profile = params.hourlyProfile;
  const peak = profile ? Math.max(...profile) : 1;
  const meanGap = 60 / (params.ratePerHour * peak);
  let time = 0;

  return {
    nextArrival() {
      for (;;) {
        time += sampleExponential(arrivals, meanGap);
        if (!profile) return time;
        // Thinning: propose arrivals at the peak rate, keep them in proportion to the hour.
        const hour = Math.floor((time % params.dayLength) / 60);
        if (thinning() * peak < (profile[hour] ?? 0)) return time;
      }
    },
    nextTrip() {
      return {
        loading: sampleLognormal(loading, params.loading),
        route: sampleLognormal(route, params.route),
      };
    },
  };
}
