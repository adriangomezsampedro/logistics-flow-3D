import { readdirSync, readFileSync } from 'node:fs';
import { toSimParams } from '../src/config/params.ts';
import type { CompanyConfig } from '../src/config/types.ts';
import { validateConfig } from '../src/config/validate.ts';
import type { ReleaseRule, SimParams, Sources } from '../src/sim/types.ts';

const directory = new URL('../configs/', import.meta.url);

export const companyIds = readdirSync(directory)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.slice(0, -'.json'.length));

export const readRaw = (id: string): unknown =>
  JSON.parse(readFileSync(new URL(`${id}.json`, directory), 'utf8'));

export function loadConfig(id: string): CompanyConfig {
  const result = validateConfig(readRaw(id), id);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.config;
}

export const loadParams = (id: string): SimParams => toSimParams(loadConfig(id));

/** Fixed arrivals and constant durations, for cases calculated by hand. */
export function fixedSources(arrivals: number[], loading: number, route: number): Sources {
  let next = 0;
  return {
    nextArrival: () => arrivals[next++] ?? null,
    nextTrip: () => ({ loading, route }),
  };
}

export function handParams(changes: Partial<SimParams> = {}): SimParams {
  return {
    docks: 1,
    trucks: 2,
    capacity: 2,
    ratePerHour: 1,
    hourlyProfile: null,
    dayLength: 600,
    loading: { mean: 30, cv: 0 },
    route: { mean: 60, cv: 0 },
    deadline: 75,
    release: { kind: 'full' },
    ...changes,
  };
}

export const RELEASE_RULES: ReleaseRule[] = [
  { kind: 'full' },
  { kind: 'full_or_max_wait', maxWait: 45 },
  { kind: 'fixed_schedule', times: [0, 120, 240, 360, 480] },
];
