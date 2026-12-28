/** Prints the indicators of every company file: npm run sim [-- <company id>] */
import { readdirSync, readFileSync } from 'node:fs';
import { compareScenarios } from '../src/analysis/comparison.ts';
import { diagnose, TEST_IDS } from '../src/analysis/diagnosis.ts';
import { runReplications } from '../src/analysis/replications.ts';
import { estimate } from '../src/analysis/statistics.ts';
import { applyScenario, toRunPlan, toSimParams, toThresholds } from '../src/config/params.ts';
import type { CompanyConfig } from '../src/config/types.ts';
import { validateConfig } from '../src/config/validate.ts';
import type { Metrics } from '../src/sim/metrics.ts';
import {
  diagnosisTexts,
  formatChange,
  scenarioTexts,
  settingsText,
  testLabel,
} from '../src/ui/analysisTexts.ts';

const directory = new URL('../configs/', import.meta.url);
const available = readdirSync(directory)
  .filter((file) => file.endsWith('.json'))
  .map((file) => file.slice(0, -'.json'.length));
const requested = process.argv[2];
if (requested && !available.includes(requested)) {
  console.error(`Unknown company "${requested}". Available: ${available.join(', ')}`);
  process.exit(1);
}

type Row = [label: string, pick: (m: Metrics) => number | null, digits: number];
const percent = (value: number | null) => (value === null ? null : 100 * value);
const ROWS: Row[] = [
  ['Total time (min)', (m) => m.totalTime, 1],
  ['Warehouse wait (min)', (m) => m.warehouseWait, 1],
  ['Dock wait (min)', (m) => m.dockWait, 2],
  ['Truck use (%)', (m) => percent(m.truckUse), 1],
  ['Dock use (%)', (m) => percent(m.dockUse), 1],
  ['Truck queue (% of time)', (m) => percent(m.truckQueueShare), 1],
  ['Dock queue (% of time)', (m) => percent(m.dockQueueShare), 1],
  ['On time (%)', (m) => percent(m.onTimeShare), 1],
  ['Pending, within deadline', (m) => m.pendingWithinDeadline, 1],
  ['Pending, overdue', (m) => m.pendingOverdue, 1],
];

function cell(results: Metrics[], [, pick, digits]: Row): string {
  const values = results.map(pick).filter((value) => value !== null);
  if (values.length < results.length) return 'no data';
  const { mean, halfWidth } = estimate(values);
  return `${mean.toFixed(digits)} ±${halfWidth.toFixed(digits)}`;
}

for (const id of requested ? [requested] : available) {
  const text = readFileSync(new URL(`${id}.json`, directory), 'utf8');
  const result = validateConfig(JSON.parse(text), id);
  if (!result.ok) {
    console.error(`${id}: invalid configuration\n  ${result.errors.join('\n  ')}`);
    process.exitCode = 1;
    continue;
  }
  const { config, warnings } = result;
  const plan = toRunPlan(config);
  const cases: [string, CompanyConfig][] = [
    ['Base', config],
    [config.scenarios.reference.name, applyScenario(config, 'reference')],
    [`A: ${config.scenarios.a.name}`, applyScenario(config, 'a')],
    [`B: ${config.scenarios.b.name}`, applyScenario(config, 'b')],
  ];
  const results = cases.map(([, c]) => runReplications(toSimParams(c), plan));

  console.log(`\n${config.company.name} - ${config.company.question}`);
  console.log(
    `Simulated data. ${plan.replications} replications of ${plan.horizon / 60} h after ${plan.warmup / 60} h of warm-up, seed ${plan.seed}. Mean ±95 % confidence interval.`,
  );
  for (const warning of warnings) console.log(`Warning: ${warning}`);
  const line = (label: string, cells: string[]) =>
    console.log(label.padEnd(25) + cells.map((text) => text.padStart(23)).join(''));
  console.log('');
  line('', cases.map(([name]) => name));
  line('Demand (units/h)', cases.map(([, c]) => String(c.demand.ratePerHour.value)));
  for (const row of ROWS) line(row[0], results.map((metrics) => cell(metrics, row)));

  const comparison = compareScenarios(
    {
      reference: toSimParams(applyScenario(config, 'reference')),
      a: toSimParams(applyScenario(config, 'a')),
      b: toSimParams(applyScenario(config, 'b')),
    },
    plan,
  );
  const scenarios = scenarioTexts(config, comparison);
  console.log(`\nScenarios: ${scenarios.headline}`);
  for (const text of scenarios.details) console.log(`  ${text}`);

  // The base values, and the reference scenario if it is different.
  const { overrides } = config.scenarios.reference;
  for (const [name, c] of cases.slice(0, Object.keys(overrides).length > 0 ? 2 : 1)) {
    const params = toSimParams(c);
    const thresholds = toThresholds(c);
    const diagnosis = diagnose(params, plan, thresholds);
    const texts = diagnosisTexts(c, params, thresholds, diagnosis);
    console.log(`\nDiagnosis, ${name} (${settingsText(c, params)}): ${texts.headline}`);
    for (const text of [...texts.evidence, ...texts.conclusion]) console.log(`  ${text}`);
    line('  Change with', TEST_IDS.map((test) => testLabel(c, test)));
    for (const [label, key] of [
      ['  Total time', 'totalTime'],
      ['  Dock wait', 'dockWait'],
      ['  Truck use', 'truckUse'],
      ['  On time', 'onTimeShare'],
    ] as const) {
      line(label, TEST_IDS.map((test) => formatChange(key, diagnosis.tests[test].change[key])));
    }
  }
}
