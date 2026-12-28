/** Every company-specific text in the interface is generated here from the company file. */
import type { BottleneckResult, Resource } from '../analysis/bottleneck.ts';
import { CAPACITY_WARNING, theoreticalCapacity } from '../config/params.ts';
import type { CompanyConfig, DataPoint, ScenarioKey, Source, Term } from '../config/types.ts';
import type { SimParams } from '../sim/types.ts';

export const NO_DATA = '–';

const numberFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });
export const formatNumber = (value: number) => numberFormat.format(value);
export const formatMinutes = (value: number | null, digits = 0) =>
  value === null
    ? NO_DATA
    : `${value.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })} min`;
export const formatPercent = (share: number | null, digits = 0) =>
  share === null ? NO_DATA : `${(100 * share).toFixed(digits)}%`;

export const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const count = (n: number, term: Term) =>
  `${formatNumber(n)} ${n === 1 ? term.singular : term.plural}`;

const DOCK: Term = { singular: 'dock', plural: 'docks' };
export const resourceTerm = (config: CompanyConfig, resource: Resource): Term =>
  resource === 'docks' ? DOCK : config.terms.vehicle;

const clock = (minutes: number) => {
  const whole = Math.floor(minutes);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(whole / 60) % 24)}:${pad(whole % 60)}`;
};

/** Operating day and clock time. Closed hours do not exist in the simulation. */
export function clockLabel(config: CompanyConfig, time: number): string {
  const dayLength = config.operatingDay.length.value * 60;
  const day = Math.floor(time / dayLength) + 1;
  return `Day ${day}, ${clock(config.operatingDay.startHour.value * 60 + (time % dayLength))}`;
}

export const formatWindow = (minutes: number) =>
  minutes % 60 === 0 ? `${minutes / 60} h` : `${formatNumber(minutes)} min`;

export function bottleneckText(
  config: CompanyConfig,
  result: BottleneckResult,
  windowMinutes: number,
): string {
  const period = `the last ${formatWindow(windowMinutes)}`;
  if (result.limiting === null) return `No resource limited the flow in ${period}.`;
  const { occupancy, queueShare } = result[result.limiting];
  const name = capitalise(resourceTerm(config, result.limiting).plural);
  const waiting =
    result.limiting === 'docks'
      ? `at least one ${config.terms.vehicle.singular} was waiting for a dock`
      : `a load was waiting for a ${config.terms.vehicle.singular}`;
  return `${name} limit the flow: ${formatPercent(occupancy)} in use, and ${waiting} during ${formatPercent(queueShare)} of ${period}.`;
}

/** Warns when demand reaches the theoretical limit; null when there is enough margin. */
export function capacityText(config: CompanyConfig, params: SimParams): string | null {
  const limits = theoreticalCapacity(params);
  const resource: Resource = limits.trucks <= limits.docks ? 'trucks' : 'docks';
  const limit = limits[resource];
  const load = params.ratePerHour / limit;
  if (load < CAPACITY_WARNING) return null;
  const consequence =
    load >= 1
      ? 'The backlog keeps growing, so the averages depend on how long the run lasts.'
      : 'With so little margin, delays vary a lot from one run to another.';
  return `Demand is ${formatPercent(load)} of the most that ${count(params[resource], resourceTerm(config, resource))} can handle (${limit.toFixed(1)} ${config.terms.unit.plural} per hour). ${consequence}`;
}

export function releaseText(config: CompanyConfig): string {
  const { unit, vehicle } = config.terms;
  const full = count(config.resources.capacity.value, unit);
  const { release } = config;
  switch (release.rule) {
    case 'full':
      return `${capitalise(vehicle.plural)} are loaded only when ${full} are waiting.`;
    case 'full_or_max_wait':
      return `${capitalise(vehicle.plural)} are loaded when ${full} are waiting, or when the oldest has waited ${formatMinutes(release.maxWait.value)}.`;
    case 'fixed_schedule':
      return `${capitalise(vehicle.plural)} are loaded at fixed times: ${formatTimes(config, release.times.value)}.`;
  }
}

const formatTimes = (config: CompanyConfig, times: number[]) =>
  times.map((t) => clock(config.operatingDay.startHour.value * 60 + t)).join(', ');

export interface AssumptionRow {
  label: string;
  value: string;
  source: Source;
  note: string;
}

type Label = (terms: CompanyConfig['terms']) => string;
const LABELS: Record<string, Label> = {
  'operatingDay.startHour': () => 'Opening time',
  'operatingDay.length': () => 'Operating hours per day',
  'resources.docks': () => 'Loading docks',
  'resources.trucks': (t) => capitalise(t.vehicle.plural),
  'resources.capacity': (t) => `${capitalise(t.vehicle.singular)} capacity`,
  'demand.ratePerHour': () => 'Average demand',
  'demand.hourlyProfile': () => 'Demand multiplier for each operating hour',
  'loading.mean': () => 'Average loading time',
  'loading.cv': () => 'Variation of loading time (standard deviation / mean)',
  'route.mean': () => 'Average route time, including return',
  'route.cv': () => 'Variation of route time (standard deviation / mean)',
  deadline: () => 'Delivery deadline',
  'release.maxWait': (t) => `Maximum wait of the oldest ${t.unit.singular} before loading`,
  'release.times': () => 'Loading times',
  'bottleneck.occupancyThreshold': () => 'Bottleneck: minimum use',
  'bottleneck.queueShareThreshold': () => 'Bottleneck: minimum share of time with a queue',
  'bottleneck.liveWindow': () => 'Bottleneck: recent period analysed',
  'simulation.warmup': () => 'Warm-up discarded',
  'simulation.horizon': () => 'Operating time measured',
  'simulation.replications': () => 'Repetitions per scenario',
};

function formatValue(config: CompanyConfig, path: string, point: DataPoint<unknown>): string {
  const { unit, vehicle } = config.terms;
  if (path === 'operatingDay.startHour') return clock((point.value as number) * 60);
  if (path === 'release.times') return formatTimes(config, point.value as number[]);
  if (Array.isArray(point.value)) return point.value.map(formatNumber).join(', ');
  const value = point.value as number;
  switch (point.unit) {
    case 'ratio':
      return formatPercent(value);
    case 'docks':
      return count(value, DOCK);
    case 'trucks':
      return count(value, vehicle);
    case 'units/truck':
      return `${count(value, unit)} per ${vehicle.singular}`;
    case 'units/h':
      return `${count(value, unit)} per hour`;
    default:
      return `${formatNumber(value)} ${point.unit}`;
  }
}

/** One row per data point of the file, in file order (scenarios excluded). */
export function assumptionRows(config: CompanyConfig): AssumptionRow[] {
  const rows: AssumptionRow[] = [];
  const visit = (value: unknown, path: string) => {
    if (typeof value !== 'object' || value === null) return;
    if ('source' in value) {
      const point = value as DataPoint<unknown>;
      const label = LABELS[path];
      if (!label) throw new Error(`No label for "${path}"`);
      rows.push({
        label: label(config.terms),
        value: formatValue(config, path, point),
        source: point.source,
        note: point.note,
      });
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (path === '' && key === 'scenarios') continue;
      visit(child, path ? `${path}.${key}` : key);
    }
  };
  visit(config, '');
  return rows;
}

/** What a scenario changes, for example "Loading docks: 4 docks". */
export function overridesText(config: CompanyConfig, key: ScenarioKey): string {
  const changes = Object.entries(config.scenarios[key].overrides).map(
    ([path, point]) => `${LABELS[path]!(config.terms)}: ${formatValue(config, path, point)}`,
  );
  return changes.join('. ') || 'Base values';
}

/** How the model works, in the words of the company. */
export function modelNotes(config: CompanyConfig): string[] {
  const { unit, vehicle, destination } = config.terms;
  return [
    `${capitalise(unit.plural)} arrive at random and independently (Poisson process).`,
    releaseText(config),
    `If no ${vehicle.singular} is free, ${unit.plural} wait in the warehouse, oldest first.`,
    'Loading and route times vary at random with a lognormal distribution: never negative, and long delays are more likely than equally large time savings.',
    `Deliveries to ${destination.plural} are spread evenly along the route. The last part is the return.`,
    `Time spent waiting for a dock does not count as ${vehicle.singular} use.`,
    'Only operating hours are simulated. Work still open at closing time continues at the next opening.',
    'Breaks, breakdowns, failed deliveries and costs are not included.',
  ];
}
