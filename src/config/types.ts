/** Company file format, version 1. See docs/CONFIG_FORMAT.md. */

export type Source = 'assumed' | 'estimated' | 'measured';

export interface DataPoint<T = number> {
  value: T;
  unit: string;
  source: Source;
  note: string;
}

export interface Term {
  singular: string;
  plural: string;
}

export interface Scenario {
  name: string;
  overrides: Record<string, DataPoint>;
}

export type ScenarioKey = 'reference' | 'a' | 'b';

export interface CompanyConfig {
  formatVersion: 1;
  id: string;
  company: { name: string; description: string; question: string; fictional: boolean };
  terms: { unit: Term; vehicle: Term; destination: Term };
  operatingDay: { startHour: DataPoint; length: DataPoint };
  resources: { docks: DataPoint; trucks: DataPoint; capacity: DataPoint };
  demand: { ratePerHour: DataPoint; hourlyProfile?: DataPoint<number[]> };
  loading: { mean: DataPoint; cv: DataPoint };
  route: { mean: DataPoint; cv: DataPoint };
  deadline: DataPoint;
  release:
    | { rule: 'full' }
    | { rule: 'full_or_max_wait'; maxWait: DataPoint }
    | { rule: 'fixed_schedule'; times: DataPoint<number[]> };
  bottleneck: {
    occupancyThreshold: DataPoint;
    queueShareThreshold: DataPoint;
    liveWindow: DataPoint;
  };
  simulation: { warmup: DataPoint; horizon: DataPoint; replications: DataPoint; seed: number };
  scenarios: Record<ScenarioKey, Scenario>;
}
