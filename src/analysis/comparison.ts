import type { Metrics } from '../sim/metrics.ts';
import type { SimParams } from '../sim/types.ts';
import { runReplications, type RunPlan } from './replications.ts';
import { estimate, type Estimate } from './statistics.ts';

export type IndicatorKey =
  | 'totalTime'
  | 'dockWait'
  | 'truckUse'
  | 'onTimeShare'
  | 'pending'
  | 'overdue';

interface Indicator {
  key: IndicatorKey;
  pick: (m: Metrics) => number | null;
  /** Which direction is an improvement; null when neither is. */
  better: 'lower' | 'higher' | null;
}

export const INDICATORS: readonly Indicator[] = [
  { key: 'totalTime', pick: (m) => m.totalTime, better: 'lower' },
  { key: 'dockWait', pick: (m) => m.dockWait, better: 'lower' },
  // High use is good for costs and bad for waiting times.
  { key: 'truckUse', pick: (m) => m.truckUse, better: null },
  { key: 'onTimeShare', pick: (m) => m.onTimeShare, better: 'higher' },
  { key: 'pending', pick: (m) => m.pendingWithinDeadline + m.pendingOverdue, better: null },
  { key: 'overdue', pick: (m) => m.pendingOverdue, better: 'lower' },
];

/** Null when some replication has no data for the indicator. */
export type Estimates = Record<IndicatorKey, Estimate | null>;

export type Verdict = 'better' | 'worse' | 'unclear' | 'neutral';

export interface Change {
  /** New value minus reference value. */
  difference: Estimate;
  verdict: Verdict;
}
export type Changes = Record<IndicatorKey, Change | null>;

const forEachIndicator = <T>(calculate: (indicator: Indicator) => T) =>
  Object.fromEntries(INDICATORS.map((i) => [i.key, calculate(i)])) as Record<IndicatorKey, T>;

function estimateAll(values: (number | null)[]): Estimate | null {
  const known = values.filter((value) => value !== null);
  return known.length === values.length ? estimate(known) : null;
}

export const summarise = (results: readonly Metrics[]): Estimates =>
  forEachIndicator(({ pick }) => estimateAll(results.map(pick)));

function judge({ mean, halfWidth }: Estimate, better: Indicator['better']): Verdict {
  if (better === null) return 'neutral';
  if (Math.abs(mean) <= halfWidth) return 'unclear';
  return mean < 0 === (better === 'lower') ? 'better' : 'worse';
}

/**
 * Compares two sets of replications pair by pair. Replication k has the same random
 * numbers in both, so the difference comes from the change and not from luck.
 */
export function compare(reference: readonly Metrics[], changed: readonly Metrics[]): Changes {
  if (reference.length !== changed.length) throw new RangeError('Replications must be paired');
  return forEachIndicator(({ pick, better }) => {
    const difference = estimateAll(
      changed.map((m, k) => {
        const after = pick(m);
        const before = pick(reference[k]!);
        return after === null || before === null ? null : after - before;
      }),
    );
    return difference && { difference, verdict: judge(difference, better) };
  });
}

export interface ScenarioComparison {
  reference: Estimates;
  a: Estimates;
  b: Estimates;
  aChange: Changes;
  bChange: Changes;
  /** B minus A. */
  bMinusA: Changes;
}

export function compareScenarios(
  params: { reference: SimParams; a: SimParams; b: SimParams },
  plan: RunPlan,
): ScenarioComparison {
  const reference = runReplications(params.reference, plan);
  const a = runReplications(params.a, plan);
  const b = runReplications(params.b, plan);
  return {
    reference: summarise(reference),
    a: summarise(a),
    b: summarise(b),
    aChange: compare(reference, a),
    bChange: compare(reference, b),
    bMinusA: compare(a, b),
  };
}
