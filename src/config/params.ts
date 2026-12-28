import type { Thresholds } from '../analysis/bottleneck.ts';
import type { RunPlan } from '../analysis/replications.ts';
import type { ReleaseRule, SimParams } from '../sim/types.ts';
import type { CompanyConfig, DataPoint, ScenarioKey } from './types.ts';

/** Returns a copy with the overrides applied to the base values. */
export function applyOverrides(
  config: CompanyConfig,
  overrides: Record<string, DataPoint>,
): CompanyConfig {
  const copy = structuredClone(config);
  for (const [path, point] of Object.entries(overrides)) {
    const keys = path.split('.');
    const last = keys.pop()!;
    let target = copy as unknown as Record<string, unknown>;
    for (const key of keys) target = target[key] as Record<string, unknown>;
    target[last] = structuredClone(point);
  }
  return copy;
}

export function applyScenario(config: CompanyConfig, key: ScenarioKey): CompanyConfig {
  return applyOverrides(config, config.scenarios[key].overrides);
}

function toReleaseRule(release: CompanyConfig['release']): ReleaseRule {
  switch (release.rule) {
    case 'full':
      return { kind: 'full' };
    case 'full_or_max_wait':
      return { kind: 'full_or_max_wait', maxWait: release.maxWait.value };
    case 'fixed_schedule':
      return { kind: 'fixed_schedule', times: release.times.value };
  }
}

/** Translates a validated company file into engine inputs. */
export function toSimParams(config: CompanyConfig): SimParams {
  return {
    docks: config.resources.docks.value,
    trucks: config.resources.trucks.value,
    capacity: config.resources.capacity.value,
    ratePerHour: config.demand.ratePerHour.value,
    hourlyProfile: config.demand.hourlyProfile?.value ?? null,
    dayLength: config.operatingDay.length.value * 60,
    loading: { mean: config.loading.mean.value, cv: config.loading.cv.value },
    route: { mean: config.route.mean.value, cv: config.route.cv.value },
    deadline: config.deadline.value,
    release: toReleaseRule(config.release),
  };
}

export function toRunPlan(config: CompanyConfig): RunPlan {
  const { warmup, horizon, replications, seed } = config.simulation;
  return {
    warmup: warmup.value * 60,
    horizon: horizon.value * 60,
    replications: replications.value,
    seed,
  };
}

export const toThresholds = ({ bottleneck }: CompanyConfig): Thresholds => ({
  occupancy: bottleneck.occupancyThreshold.value,
  queueShare: bottleneck.queueShareThreshold.value,
});

/** Share of the theoretical limit from which demand is reported as too close to it. */
export const CAPACITY_WARNING = 0.95;

/** Long-run upper limits with full loads, in units per hour (docs/MODEL.md, section 7). */
export function theoreticalCapacity(params: SimParams): { trucks: number; docks: number } {
  const { trucks, docks, capacity, loading, route } = params;
  return {
    trucks: (trucks * capacity * 60) / (loading.mean + route.mean),
    docks: (docks * capacity * 60) / loading.mean,
  };
}
