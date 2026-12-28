import type { Metrics } from '../sim/metrics.ts';

export type Resource = 'docks' | 'trucks';

export interface Thresholds {
  occupancy: number;
  queueShare: number;
}

export interface ResourceLoad {
  occupancy: number;
  /** Share of the window with somebody waiting for this resource. */
  queueShare: number;
  overThreshold: boolean;
}

export interface BottleneckResult {
  /** The resource that limits the flow, or null if none does. */
  limiting: Resource | null;
  docks: ResourceLoad;
  trucks: ResourceLoad;
}

type Signals = Pick<Metrics, 'dockUse' | 'dockQueueShare' | 'truckUse' | 'truckQueueShare'>;

/** A resource limits the flow when it is busy AND others wait for it (docs/MODEL.md, section 5). */
export function detectBottleneck(m: Signals, thresholds: Thresholds): BottleneckResult {
  const load = (occupancy: number, queueShare: number): ResourceLoad => ({
    occupancy,
    queueShare,
    overThreshold: occupancy >= thresholds.occupancy && queueShare >= thresholds.queueShare,
  });
  const docks = load(m.dockUse, m.dockQueueShare);
  const trucks = load(m.truckUse, m.truckQueueShare);

  let limiting: Resource | null = null;
  if (docks.overThreshold && trucks.overThreshold) {
    const difference = docks.occupancy - trucks.occupancy || docks.queueShare - trucks.queueShare;
    limiting = difference > 0 ? 'docks' : 'trucks';
  } else if (docks.overThreshold) limiting = 'docks';
  else if (trucks.overThreshold) limiting = 'trucks';
  return { limiting, docks, trucks };
}
