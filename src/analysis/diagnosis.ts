import type { Metrics } from '../sim/metrics.ts';
import type { SimParams } from '../sim/types.ts';
import { detectBottleneck, type BottleneckResult, type Thresholds } from './bottleneck.ts';
import { compare, summarise, type Changes, type Estimates } from './comparison.ts';
import { runReplications, type RunPlan } from './replications.ts';

/** Improvements tested one at a time, always from the current settings. */
export const LOADING_REDUCTION = 0.2;
const TESTS = {
  dock: (p: SimParams): SimParams => ({ ...p, docks: p.docks + 1 }),
  truck: (p: SimParams): SimParams => ({ ...p, trucks: p.trucks + 1 }),
  loading: (p: SimParams): SimParams => ({
    ...p,
    loading: { ...p.loading, mean: p.loading.mean * (1 - LOADING_REDUCTION) },
  }),
};
export type TestId = keyof typeof TESTS;
export const TEST_IDS = Object.keys(TESTS) as TestId[];

export interface TestResult {
  estimates: Estimates;
  change: Changes;
}

export interface Diagnosis {
  /** Detection rule applied to the averages of all replications. */
  bottleneck: BottleneckResult;
  current: Estimates;
  tests: Record<TestId, TestResult>;
  /** Test that clearly reduces the total time most, or null if none does. */
  best: TestId | null;
  /** Other tests whose total time is not clearly different from the best one. */
  similarToBest: TestId[];
  /**
   * Whether adding the limiting resource helps, and the other resource does not
   * clearly help more. Null when no resource limits the flow.
   */
  confirmed: boolean | null;
}

const average = (results: readonly Metrics[], pick: (m: Metrics) => number) =>
  results.reduce((sum, m) => sum + pick(m), 0) / results.length;

export function diagnose(params: SimParams, plan: RunPlan, thresholds: Thresholds): Diagnosis {
  const current = runReplications(params, plan);
  const runs = Object.fromEntries(
    TEST_IDS.map((id) => [id, runReplications(TESTS[id](params), plan)]),
  ) as Record<TestId, Metrics[]>;
  const tests = Object.fromEntries(
    TEST_IDS.map((id) => [
      id,
      { estimates: summarise(runs[id]), change: compare(current, runs[id]) },
    ]),
  ) as Record<TestId, TestResult>;

  const bottleneck = detectBottleneck(
    {
      dockUse: average(current, (m) => m.dockUse),
      dockQueueShare: average(current, (m) => m.dockQueueShare),
      truckUse: average(current, (m) => m.truckUse),
      truckQueueShare: average(current, (m) => m.truckQueueShare),
    },
    thresholds,
  );

  const helps = (id: TestId) => tests[id].change.totalTime?.verdict === 'better';
  const saving = (id: TestId) => tests[id].change.totalTime!.difference.mean;
  /** How the total time of one test compares with another. */
  const versus = (id: TestId, other: TestId) =>
    compare(runs[other], runs[id]).totalTime?.verdict ?? 'unclear';

  const [best = null] = TEST_IDS.filter(helps).sort((a, b) => saving(a) - saving(b));
  const similarToBest =
    best === null ? [] : TEST_IDS.filter((id) => id !== best && versus(best, id) === 'unclear');

  let confirmed: boolean | null = null;
  if (bottleneck.limiting !== null) {
    const [limiting, other]: TestId[] =
      bottleneck.limiting === 'docks' ? ['dock', 'truck'] : ['truck', 'dock'];
    confirmed = helps(limiting!) && versus(other!, limiting!) !== 'better';
  }
  return { bottleneck, current: summarise(current), tests, best, similarToBest, confirmed };
}
