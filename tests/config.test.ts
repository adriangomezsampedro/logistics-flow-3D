import { describe, expect, it } from 'vitest';
import { applyScenario, toSimParams } from '../src/config/params.ts';
import { validateConfig } from '../src/config/validate.ts';
import { companyIds, loadConfig, readRaw } from './helpers.ts';

const FIRST = 'urban-delivery';

/** Validates a copy of the first example after changing or deleting (undefined) one field. */
function withChange(path: string, value: unknown) {
  const raw = structuredClone(readRaw(FIRST)) as Record<string, any>;
  const keys = path.split('/');
  const last = keys.pop()!;
  const target = keys.reduce((object, key) => object[key], raw);
  if (value === undefined) delete target[last];
  else target[last] = value;
  return validateConfig(raw, FIRST);
}

const errorsOf = (result: ReturnType<typeof validateConfig>) => (result.ok ? [] : result.errors);
const warningsOf = (result: ReturnType<typeof validateConfig>) =>
  result.ok ? result.warnings : result.errors;
const point = (value: unknown, unit: string) => ({ value, unit, source: 'assumed', note: 'Test' });

it.each(companyIds)('%s is valid and has no warnings', (id) => {
  expect(validateConfig(readRaw(id), id)).toMatchObject({ ok: true, warnings: [] });
});

describe('errors', () => {
  it.each([
    ['resources/docks/value', 0, 'resources.docks.value: expected a whole number from 1 to 12, got 0'],
    ['resources/trucks/value', 2.5, 'resources.trucks.value: expected a whole number from 1 to 30, got 2.5'],
    ['resources/docks', undefined, 'resources.docks: missing required field'],
    ['resources/dokcs', 3, 'resources.dokcs: unknown field'],
    ['demand/ratePerHour/value', '10', 'demand.ratePerHour.value: expected a number above 0, got "10"'],
    ['loading/mean/unit', 'h', 'loading.mean.unit: expected "min", got "h"'],
    ['route/mean/source', 'guess', 'route.mean.source: expected "assumed", "estimated", "measured", got "guess"'],
    ['deadline/note', '', 'deadline.note: expected non-empty text, got ""'],
    ['deadline', undefined, 'deadline: missing required field'],
    ['company/name', undefined, 'company.name: missing required field'],
    ['release/rule', 'daily', 'release.rule: expected "full", "full_or_max_wait", "fixed_schedule", got "daily"'],
    ['release/maxWait', undefined, 'release.maxWait: missing required field'],
    ['simulation/replications/value', 10, 'simulation.replications.value: expected a whole number of 30 or more, got 10'],
    ['id', 'other', 'id: expected the file name "urban-delivery", got "other"'],
    ['scenarios/b', undefined, 'scenarios.b: missing required field'],
    ['operatingDay/startHour/value', 15, 'operatingDay: expected start + length of 24 h or less, got 27 h'],
  ])('%s = %j', (path, value, message) => {
    expect(errorsOf(withChange(path, value))).toEqual([message]);
  });

  it('reports every problem at once', () => {
    const raw = structuredClone(readRaw(FIRST)) as Record<string, any>;
    raw.resources.docks.value = -1;
    delete raw.route.cv;
    expect(errorsOf(validateConfig(raw))).toHaveLength(2);
  });

  it.each([null, [], 'text', {}])('rejects %j without crashing', (raw) => {
    expect(validateConfig(raw).ok).toBe(false);
  });

  it('checks the hourly profile', () => {
    const profile = (value: number[]) =>
      errorsOf(withChange('demand/hourlyProfile', point(value, 'multiplier')));
    expect(profile(Array(12).fill(1))).toEqual([]);
    expect(profile(Array(10).fill(1))[0]).toContain('expected 12 numbers');
    expect(profile(Array(12).fill(2))[0]).toContain('expected an average of 1, got 2.000');
  });

  it('checks the fixed schedule', () => {
    const times = (value: number[]) =>
      errorsOf(withChange('release', { rule: 'fixed_schedule', times: point(value, 'min') }));
    expect(times([0, 120, 700])).toEqual([]);
    expect(times([120, 60])[0]).toContain('increasing list');
    expect(times([720])[0]).toContain('before closing (720 min)');
  });

  it('checks scenario overrides', () => {
    const override = (path: string, value: unknown) =>
      errorsOf(withChange('scenarios/a/overrides', { [path]: value }))[0];
    expect(override('resources.docks', point(0, 'docks'))).toContain('whole number from 1 to 12');
    expect(override('resources.forklifts', point(1, 'docks'))).toContain('cannot be overridden');
    expect(override('company.name', point(1, 'docks'))).toContain('cannot be overridden');
  });
});

describe('warnings', () => {
  it('demand near the theoretical limit', () => {
    const warnings = warningsOf(withChange('demand/ratePerHour/value', 14));
    expect(warnings).toEqual([
      'demand is 105 % of the theoretical limit of the trucks (13.3 units/h); the backlog may grow without limit',
    ]);
  });

  it('deadline that cannot normally be met', () => {
    expect(warningsOf(withChange('deadline/value', 100)).join()).toContain('longer than the deadline');
  });
});

it('scenarios change only what they list and leave the base untouched', () => {
  const config = loadConfig(FIRST);
  const before = structuredClone(config);
  const base = toSimParams(config);
  expect(toSimParams(applyScenario(config, 'a'))).toEqual({ ...base, ratePerHour: 12, docks: 4 });
  expect(toSimParams(applyScenario(config, 'b'))).toEqual({ ...base, ratePerHour: 12, trucks: 6 });
  expect(config).toEqual(before);
});
