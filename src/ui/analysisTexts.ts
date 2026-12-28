/** Words for the scenario comparison and the diagnosis. Everything comes from the results. */
import type { Resource, Thresholds } from '../analysis/bottleneck.ts';
import type { Change, Changes, IndicatorKey, ScenarioComparison } from '../analysis/comparison.ts';
import { LOADING_REDUCTION, type Diagnosis, type TestId } from '../analysis/diagnosis.ts';
import type { RunPlan } from '../analysis/replications.ts';
import type { Estimate } from '../analysis/statistics.ts';
import type { CompanyConfig } from '../config/types.ts';
import type { SimParams } from '../sim/types.ts';
import {
  capitalise,
  count,
  formatPercent,
  formatWindow,
  NO_DATA,
  resourceTerm,
} from './texts.ts';

interface Format {
  scale: number;
  digits: number;
  /** Unit after a value, and after a difference. */
  unit: string;
  differenceUnit: string;
}

const MINUTES: Format = { scale: 1, digits: 1, unit: ' min', differenceUnit: ' min' };
const SHARE: Format = { scale: 100, digits: 1, unit: '%', differenceUnit: ' points' };
const COUNT: Format = { scale: 1, digits: 1, unit: '', differenceUnit: '' };
const FORMATS: Record<IndicatorKey, Format> = {
  totalTime: MINUTES,
  dockWait: MINUTES,
  truckUse: SHARE,
  onTimeShare: SHARE,
  pending: COUNT,
  overdue: COUNT,
};

export const indicatorLabel = (config: CompanyConfig, key: IndicatorKey): string => {
  const { unit, vehicle } = config.terms;
  const labels: Record<IndicatorKey, string> = {
    totalTime: `Total time per ${unit.singular}`,
    dockWait: 'Dock wait',
    truckUse: `${capitalise(vehicle.singular)} use`,
    onTimeShare: 'On-time deliveries',
    pending: `${capitalise(unit.plural)} pending at the end`,
    overdue: `${capitalise(unit.plural)} overdue at the end`,
  };
  return labels[key];
};

const fixed = (value: number, digits: number) =>
  value.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** "119.8 min ±2.7" */
export function formatEstimate(key: IndicatorKey, estimate: Estimate | null): string {
  if (!estimate) return NO_DATA;
  const { scale, digits, unit } = FORMATS[key];
  return `${fixed(estimate.mean * scale, digits)}${unit} ±${fixed(estimate.halfWidth * scale, digits)}`;
}

/** True when the difference would be shown as zero. */
const isNegligible = (key: IndicatorKey, { difference }: Change) => {
  const { scale, digits } = FORMATS[key];
  return Number((difference.mean * scale).toFixed(digits)) === 0;
};

const MARKS = { better: '✓ ', worse: '✕ ', unclear: '≈ ', neutral: '' };

/** "✓ −15.5 min ±2.4" */
export function formatChange(key: IndicatorKey, change: Change | null): string {
  if (!change) return NO_DATA;
  const { scale, digits, differenceUnit } = FORMATS[key];
  const { mean, halfWidth } = change.difference;
  if (isNegligible(key, change)) return '≈ no change';
  const sign = mean < 0 ? '−' : '+';
  return `${MARKS[change.verdict]}${sign}${fixed(Math.abs(mean) * scale, digits)}${differenceUnit} ±${fixed(halfWidth * scale, digits)}`;
}

/** "15.5 min shorter (95% interval: 13.1 to 17.9)", or null if there is no clear difference. */
function describe(key: 'totalTime' | 'onTimeShare', change: Change | null): string | null {
  if (!change || change.verdict === 'unclear' || isNegligible(key, change)) return null;
  const { scale, digits, differenceUnit } = FORMATS[key];
  const { mean, halfWidth } = change.difference;
  const size = Math.abs(mean) * scale;
  const margin = halfWidth * scale;
  const word = key === 'totalTime' ? ['shorter', 'longer'] : ['lower', 'higher'];
  return `${fixed(size, digits)}${differenceUnit} ${word[mean < 0 ? 0 : 1]} (95% interval: ${fixed(size - margin, digits)} to ${fixed(size + margin, digits)})`;
}

/** One sentence with the changes in total time and on-time deliveries. */
function describeChanges(config: CompanyConfig, subject: string, changes: Changes): string {
  const time = describe('totalTime', changes.totalTime);
  const onTime = describe('onTimeShare', changes.onTimeShare);
  const parts = [
    time && `the total time per ${config.terms.unit.singular} is ${time}`,
    onTime && `the share of on-time deliveries is ${onTime}`,
  ].filter((part) => part !== null);
  if (parts.length === 0) {
    return `${subject}: no clear difference in total time or on-time deliveries.`;
  }
  return `${subject}: ${parts.join(', and ')}.`;
}

export const planText = (plan: RunPlan) =>
  `${plan.replications} runs of ${formatWindow(plan.horizon)} per case, after ${formatWindow(plan.warmup)} of warm-up, with the same random numbers in every case (seed ${plan.seed}). Values are averages ± 95% confidence interval.`;

export function scenarioTexts(config: CompanyConfig, result: ScenarioComparison) {
  const { reference, a, b } = config.scenarios;
  const verdicts = [result.bMinusA.totalTime, result.bMinusA.onTimeShare]
    .filter((change) => change !== null)
    .map((change) => change.verdict);
  const bWins = verdicts.includes('better');
  const aWins = verdicts.includes('worse');

  let headline: string;
  if (bWins && aWins) headline = 'Mixed result: each option is better in one indicator.';
  else if (bWins) headline = `Better option: B, ${b.name}`;
  else if (aWins) headline = `Better option: A, ${a.name}`;
  else headline = 'No clear difference between A and B';

  return {
    headline,
    details: [
      describeChanges(config, 'B compared with A', result.bMinusA),
      describeChanges(config, `A compared with “${reference.name}”`, result.aChange),
      describeChanges(config, `B compared with “${reference.name}”`, result.bChange),
      'Costs are not included, so this is not yet an investment decision.',
    ],
  };
}

export const testLabel = (config: CompanyConfig, id: TestId): string =>
  ({
    dock: '+1 dock',
    truck: `+1 ${config.terms.vehicle.singular}`,
    loading: `−${formatPercent(LOADING_REDUCTION)} loading time`,
  })[id];

export function settingsText(config: CompanyConfig, params: SimParams): string {
  return `${count(params.docks, resourceTerm(config, 'docks'))}, ${count(params.trucks, config.terms.vehicle)}, ${count(params.ratePerHour, config.terms.unit)} per hour`;
}

export function diagnosisTexts(
  config: CompanyConfig,
  params: SimParams,
  thresholds: Thresholds,
  result: Diagnosis,
) {
  const { bottleneck, tests, best, similarToBest, confirmed } = result;
  const { vehicle, unit } = config.terms;
  const name = (resource: Resource) => capitalise(resourceTerm(config, resource).plural);
  const { limiting } = bottleneck;

  const evidence = (resource: Resource) => {
    const load = bottleneck[resource];
    const waiting =
      resource === 'docks'
        ? `a ${vehicle.singular} waiting for a dock`
        : `a load waiting for a ${vehicle.singular}`;
    return `${name(resource)}: ${formatPercent(load.occupancy)} in use, and ${waiting} ${formatPercent(load.queueShare)} of the time.`;
  };

  const conclusion: string[] = [];
  if (limiting !== null) {
    const added = testLabel(config, limiting === 'docks' ? 'dock' : 'truck');
    const other = testLabel(config, limiting === 'docks' ? 'truck' : 'dock');
    const helps =
      tests[limiting === 'docks' ? 'dock' : 'truck'].change.totalTime?.verdict === 'better';
    if (confirmed) {
      conclusion.push(
        `The tests confirm it: ${added} reduces the total time, and ${other} does not do better.`,
      );
    } else {
      const reason = helps
        ? `${other} reduces the total time more than ${added}`
        : `${added} does not clearly reduce the total time`;
      conclusion.push(
        `The tests do not confirm it: ${reason}. Do not rely on this detection alone.`,
      );
    }
  }
  if (best === null) {
    conclusion.push(`None of the three tests clearly reduces the total time per ${unit.singular}.`);
  } else {
    const change = tests[best].change.totalTime!;
    const share = Math.abs(change.difference.mean) / result.current.totalTime!.mean;
    const similar = similarToBest.map((id) => testLabel(config, id)).join(' and ');
    conclusion.push(
      `Largest reduction: ${testLabel(config, best)}. The total time per ${unit.singular} is ${describe('totalTime', change) ?? 'almost the same'}, a change of ${formatPercent(share, 1)}.` +
        (similar ? ` The result of ${similar} is not clearly different.` : ''),
    );
  }
  const loading = tests.loading.change.totalTime;
  if (loading?.verdict === 'better') {
    const total = -loading.difference.mean;
    const direct = params.loading.mean * LOADING_REDUCTION;
    if (total > direct) {
      conclusion.push(
        `With ${testLabel(config, 'loading')}, ${fixed(direct, 1)} of the ${fixed(total, 1)} min saved come from the shorter loading itself. The rest is less waiting.`,
      );
    }
  }

  return {
    headline:
      limiting === null
        ? 'No resource limits the flow with these settings'
        : `${name(limiting)} limit the flow`,
    evidence: [
      evidence('docks'),
      evidence('trucks'),
      `Rule: a resource limits the flow from ${formatPercent(thresholds.occupancy)} in use and a queue ${formatPercent(thresholds.queueShare)} of the time, both on average over all runs.`,
    ],
    conclusion,
  };
}
