import { expect, it } from 'vitest';
import { detectBottleneck } from '../src/analysis/bottleneck.ts';

const thresholds = { occupancy: 0.85, queueShare: 0.1 };
type Signals = [dockUse: number, dockQueueShare: number, truckUse: number, truckQueueShare: number];
const limiting = ([dockUse, dockQueueShare, truckUse, truckQueueShare]: Signals) =>
  detectBottleneck({ dockUse, dockQueueShare, truckUse, truckQueueShare }, thresholds).limiting;

const cases: [string, Signals, string | null][] = [
  ['nothing busy', [0.4, 0, 0.7, 0.05], null],
  ['busy without a queue is efficient use', [0.5, 0, 0.95, 0.05], null],
  ['a queue at low occupancy is random variation', [0.5, 0.3, 0.7, 0.3], null],
  ['trucks', [0.5, 0, 0.91, 0.37], 'trucks'],
  ['docks, even if loads also wait for blocked trucks', [0.88, 0.33, 0.77, 0.24], 'docks'],
  ['exactly at both thresholds', [0.85, 0.1, 0.5, 0], 'docks'],
  ['both: the busier one', [0.9, 0.5, 0.95, 0.2], 'trucks'],
  ['both equally busy: the longer queue', [0.9, 0.5, 0.9, 0.2], 'docks'],
];

it.each(cases)('%s', (_, signals, expected) => {
  expect(limiting(signals)).toBe(expected);
});
