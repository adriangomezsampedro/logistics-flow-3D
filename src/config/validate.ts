import { applyOverrides, CAPACITY_WARNING, theoreticalCapacity, toSimParams } from './params.ts';
import type { CompanyConfig, DataPoint } from './types.ts';

export type ValidationResult =
  | { ok: true; config: CompanyConfig; warnings: string[] }
  | { ok: false; errors: string[] };

interface Rule {
  unit: string;
  expected: string;
  test: (value: unknown) => boolean;
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const wholeNumber = (unit: string, min: number, max = Infinity): Rule => ({
  unit,
  expected:
    max === Infinity
      ? `a whole number of ${min} or more`
      : `a whole number from ${min} to ${max}`,
  test: (v) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max,
});
const positive = (unit: string): Rule => ({
  unit,
  expected: 'a number above 0',
  test: (v) => isNumber(v) && v > 0,
});
const range = (unit: string, min: number, max: number): Rule => ({
  unit,
  expected: `a number from ${min} to ${max}`,
  test: (v) => isNumber(v) && v >= min && v <= max,
});

/** Every data point, with its unit and allowed values. */
const DATA_POINTS: Record<string, Rule> = {
  'operatingDay.startHour': {
    unit: 'h',
    expected: 'a number from 0 to under 24',
    test: (v) => isNumber(v) && v >= 0 && v < 24,
  },
  'operatingDay.length': wholeNumber('h', 1, 24),
  'resources.docks': wholeNumber('docks', 1, 12),
  'resources.trucks': wholeNumber('trucks', 1, 30),
  'resources.capacity': wholeNumber('units/truck', 1),
  'demand.ratePerHour': positive('units/h'),
  'demand.hourlyProfile': {
    unit: 'multiplier',
    expected: 'a list of numbers of 0 or more',
    test: (v) => Array.isArray(v) && v.every((x) => isNumber(x) && x >= 0),
  },
  'loading.mean': positive('min'),
  'loading.cv': range('ratio', 0, 2),
  'route.mean': positive('min'),
  'route.cv': range('ratio', 0, 2),
  deadline: positive('min'),
  'release.maxWait': positive('min'),
  'release.times': {
    unit: 'min',
    expected: 'an increasing list of minutes after opening, 0 or more',
    test: (v) =>
      Array.isArray(v) &&
      v.length > 0 &&
      v.every((x, i) => isNumber(x) && x >= 0 && (i === 0 || x > v[i - 1])),
  },
  'bottleneck.occupancyThreshold': {
    unit: 'ratio',
    expected: 'a number above 0, up to 1',
    test: (v) => isNumber(v) && v > 0 && v <= 1,
  },
  'bottleneck.queueShareThreshold': range('ratio', 0, 1),
  'bottleneck.liveWindow': positive('min'),
  'simulation.warmup': {
    unit: 'h',
    expected: 'a number of 0 or more',
    test: (v) => isNumber(v) && v >= 0,
  },
  'simulation.horizon': positive('h'),
  'simulation.replications': wholeNumber('runs', 30),
};

const OVERRIDABLE = [
  'resources.docks',
  'resources.trucks',
  'resources.capacity',
  'demand.ratePerHour',
  'loading.mean',
  'loading.cv',
  'route.mean',
  'route.cv',
  'deadline',
  'release.maxWait',
];

const SOURCES = ['assumed', 'estimated', 'measured'];
const RELEASE_FIELDS: Record<string, string[]> = {
  full: [],
  full_or_max_wait: ['maxWait'],
  fixed_schedule: ['times'],
};
const SCENARIO_KEYS = ['reference', 'a', 'b'] as const;

type Obj = Record<string, unknown>;
const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const show = (value: unknown) => JSON.stringify(value) ?? 'nothing';

/** Checks a parsed company file. Reports every problem found, not only the first. */
export function validateConfig(raw: unknown, fileId?: string): ValidationResult {
  const errors: string[] = [];
  const fail = (path: string, expected: string, got: unknown) =>
    void errors.push(`${path}: expected ${expected}, got ${show(got)}`);

  /** Checks that `value` is an object with exactly these fields. */
  const fields = (
    path: string,
    value: unknown,
    required: string[],
    optional: string[] = [],
  ): Obj | null => {
    if (!isObject(value)) {
      fail(path || 'file', 'an object', value);
      return null;
    }
    const at = (key: string) => (path ? `${path}.${key}` : key);
    for (const key of required) {
      if (!Object.hasOwn(value, key)) errors.push(`${at(key)}: missing required field`);
    }
    for (const key of Object.keys(value)) {
      if (!required.includes(key) && !optional.includes(key)) {
        errors.push(`${at(key)}: unknown field`);
      }
    }
    return value;
  };

  const text = (path: string, value: unknown) => {
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) {
      fail(path, 'non-empty text', value);
    }
  };

  const dataPoint = (path: string, value: unknown, rule: Rule) => {
    if (value === undefined) return;
    const point = fields(path, value, ['value', 'unit', 'source', 'note']);
    if (!point) return;
    if (point.value !== undefined && !rule.test(point.value)) {
      fail(`${path}.value`, rule.expected, point.value);
    }
    if (point.unit !== undefined && point.unit !== rule.unit) {
      fail(`${path}.unit`, `"${rule.unit}"`, point.unit);
    }
    if (point.source !== undefined && !SOURCES.includes(point.source as string)) {
      fail(`${path}.source`, SOURCES.map((s) => `"${s}"`).join(', '), point.source);
    }
    text(`${path}.note`, point.note);
  };

  /** A section made of data points, plus fields checked by the caller. */
  const section = (
    root: Obj,
    name: string,
    required: string[],
    optional: string[] = [],
    other: string[] = [],
  ): Obj | null => {
    if (root[name] === undefined) return null;
    const value = fields(name, root[name], [...required, ...other], optional);
    if (!value) return null;
    for (const key of [...required, ...optional]) {
      const path = `${name}.${key}`;
      dataPoint(path, value[key], DATA_POINTS[path]!);
    }
    return value;
  };

  const root = fields('', raw, [
    'formatVersion',
    'id',
    'company',
    'terms',
    'operatingDay',
    'resources',
    'demand',
    'loading',
    'route',
    'deadline',
    'release',
    'bottleneck',
    'simulation',
    'scenarios',
  ]);
  if (!root) return { ok: false, errors };

  if (root.formatVersion !== undefined && root.formatVersion !== 1) {
    fail('formatVersion', '1', root.formatVersion);
  }
  if (root.id !== undefined) {
    if (typeof root.id !== 'string' || !/^[a-z0-9-]+$/.test(root.id)) {
      fail('id', 'lowercase letters, digits and hyphens', root.id);
    } else if (fileId !== undefined && root.id !== fileId) {
      fail('id', `the file name "${fileId}"`, root.id);
    }
  }
  if (root.company !== undefined) {
    const keys = ['name', 'description', 'question'];
    const company = fields('company', root.company, [...keys, 'fictional']);
    if (company) {
      for (const key of keys) text(`company.${key}`, company[key]);
      if (company.fictional !== undefined && typeof company.fictional !== 'boolean') {
        fail('company.fictional', 'true or false', company.fictional);
      }
    }
  }
  if (root.terms !== undefined) {
    const keys = ['unit', 'vehicle', 'destination'];
    const terms = fields('terms', root.terms, keys);
    for (const key of terms ? keys : []) {
      if (terms![key] === undefined) continue;
      const term = fields(`terms.${key}`, terms![key], ['singular', 'plural']);
      if (!term) continue;
      text(`terms.${key}.singular`, term.singular);
      text(`terms.${key}.plural`, term.plural);
    }
  }

  section(root, 'operatingDay', ['startHour', 'length']);
  section(root, 'resources', ['docks', 'trucks', 'capacity']);
  section(root, 'demand', ['ratePerHour'], ['hourlyProfile']);
  section(root, 'loading', ['mean', 'cv']);
  section(root, 'route', ['mean', 'cv']);
  dataPoint('deadline', root.deadline, DATA_POINTS.deadline!);
  section(root, 'bottleneck', ['occupancyThreshold', 'queueShareThreshold', 'liveWindow']);

  const simulation = section(root, 'simulation', ['warmup', 'horizon', 'replications'], [], ['seed']);
  if (simulation?.seed !== undefined) {
    const { seed } = simulation;
    if (!Number.isSafeInteger(seed) || (seed as number) < 0) {
      fail('simulation.seed', 'a whole number of 0 or more', seed);
    }
  }

  const rule = isObject(root.release) ? root.release.rule : undefined;
  if (root.release !== undefined) {
    if (!isObject(root.release)) fail('release', 'an object', root.release);
    else if (rule === undefined) errors.push('release.rule: missing required field');
    else if (typeof rule !== 'string' || !Object.hasOwn(RELEASE_FIELDS, rule)) {
      fail('release.rule', Object.keys(RELEASE_FIELDS).map((r) => `"${r}"`).join(', '), rule);
    } else {
      section(root, 'release', RELEASE_FIELDS[rule]!, [], ['rule']);
    }
  }

  if (root.scenarios !== undefined) {
    const scenarios = fields('scenarios', root.scenarios, [...SCENARIO_KEYS]);
    for (const key of scenarios ? SCENARIO_KEYS : []) {
      if (scenarios![key] === undefined) continue;
      const path = `scenarios.${key}`;
      const scenario = fields(path, scenarios![key], ['name', 'overrides']);
      if (!scenario) continue;
      text(`${path}.name`, scenario.name);
      if (scenario.overrides === undefined) continue;
      if (!isObject(scenario.overrides)) {
        fail(`${path}.overrides`, 'an object', scenario.overrides);
        continue;
      }
      for (const [target, point] of Object.entries(scenario.overrides)) {
        const at = `${path}.overrides["${target}"]`;
        if (!OVERRIDABLE.includes(target)) {
          errors.push(`${at}: cannot be overridden; allowed: ${OVERRIDABLE.join(', ')}`);
        } else if (target === 'release.maxWait' && rule !== 'full_or_max_wait') {
          errors.push(`${at}: only allowed with release.rule "full_or_max_wait"`);
        } else {
          dataPoint(at, point, DATA_POINTS[target]!);
        }
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  const config = raw as CompanyConfig;
  errors.push(...crossErrors(config));
  if (errors.length > 0) return { ok: false, errors };

  const warnings = crossWarnings(config, '');
  for (const key of SCENARIO_KEYS) {
    const overrides: Record<string, DataPoint> = config.scenarios[key].overrides;
    if (Object.keys(overrides).length === 0) continue;
    warnings.push(...crossWarnings(applyOverrides(config, overrides), `scenarios.${key}: `));
  }
  return { ok: true, config, warnings };
}

/** Rules that involve several fields. None of these fields can be overridden. */
function crossErrors(config: CompanyConfig): string[] {
  const errors: string[] = [];
  const start = config.operatingDay.startHour.value;
  const length = config.operatingDay.length.value;
  if (start + length > 24) {
    errors.push(`operatingDay: expected start + length of 24 h or less, got ${start + length} h`);
  }
  const profile = config.demand.hourlyProfile?.value;
  if (profile) {
    const mean = profile.reduce((sum, x) => sum + x, 0) / profile.length;
    if (profile.length !== length) {
      errors.push(
        `demand.hourlyProfile.value: expected ${length} numbers (one per operating hour), got ${profile.length}`,
      );
    } else if (Math.abs(mean - 1) > 0.01) {
      errors.push(`demand.hourlyProfile.value: expected an average of 1, got ${mean.toFixed(3)}`);
    }
  }
  if (config.release.rule === 'fixed_schedule') {
    const last = config.release.times.value.at(-1)!;
    if (last >= length * 60) {
      errors.push(
        `release.times.value: expected times before closing (${length * 60} min), got ${last}`,
      );
    }
  }
  return errors;
}

function crossWarnings(config: CompanyConfig, prefix: string): string[] {
  const warnings: string[] = [];
  const params = toSimParams(config);
  const limits = theoreticalCapacity(params);
  const limit = Math.min(limits.trucks, limits.docks);
  if (params.ratePerHour >= CAPACITY_WARNING * limit) {
    const resource = limits.trucks <= limits.docks ? 'trucks' : 'docks';
    const load = Math.round((100 * params.ratePerHour) / limit);
    warnings.push(
      `${prefix}demand is ${load} % of the theoretical limit of the ${resource} (${limit.toFixed(1)} units/h); the backlog may grow without limit`,
    );
  }
  const cycle = params.loading.mean + params.route.mean;
  if (cycle > params.deadline) {
    warnings.push(
      `${prefix}average loading + route time (${cycle} min) is longer than the deadline (${params.deadline} min)`,
    );
  }
  if (params.release.kind === 'full_or_max_wait' && params.release.maxWait >= params.deadline) {
    warnings.push(
      `${prefix}release.maxWait (${params.release.maxWait} min) is not shorter than the deadline (${params.deadline} min)`,
    );
  }
  const window = config.bottleneck.liveWindow.value;
  if (window < cycle) {
    warnings.push(
      `${prefix}bottleneck.liveWindow (${window} min) is shorter than one average truck cycle (${cycle} min)`,
    );
  }
  return warnings;
}
