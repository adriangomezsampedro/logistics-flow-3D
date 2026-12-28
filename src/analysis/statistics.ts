export interface Estimate {
  mean: number;
  /** Half-width of the 95 % confidence interval. */
  halfWidth: number;
  n: number;
}

/** 97.5 % quantile of Student's t (series expansion, accurate to 0.001 from 9 degrees of freedom). */
export function tQuantile975(df: number): number {
  if (df < 9) throw new RangeError('At least 10 values are needed for a confidence interval');
  const z = 1.959963985;
  return (
    z +
    (z ** 3 + z) / (4 * df) +
    (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2) +
    (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * df ** 3)
  );
}

export function estimate(values: readonly number[]): Estimate {
  const n = values.length;
  const t = tQuantile975(n - 1);
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1);
  return { mean, halfWidth: t * Math.sqrt(variance / n), n };
}
