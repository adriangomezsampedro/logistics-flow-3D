import type { Simulation } from './simulation.ts';

/** Indicators over [from, to). Averages are null when there is nothing to average. */
export interface Metrics {
  from: number;
  to: number;
  arrived: number;
  delivered: number;
  trips: number;
  unitsPerTrip: number | null;
  /** Arrival to delivery, min. */
  totalTime: number | null;
  /** Arrival to truck assignment, min. */
  warehouseWait: number | null;
  /** Truck assigned to dock occupied, min. */
  dockWait: number | null;
  truckUse: number;
  dockUse: number;
  /** Share of the window with a load due and no free truck. */
  truckQueueShare: number;
  /** Share of the window with at least one truck waiting for a dock. */
  dockQueueShare: number;
  onTimeShare: number | null;
  /** Not delivered yet at `to`. */
  pendingWithinDeadline: number;
  pendingOverdue: number;
}

export function measure(sim: Simulation, from: number, to: number): Metrics {
  if (!(from >= 0 && from < to && to <= sim.now)) {
    throw new RangeError(`Invalid window ${from}-${to} at simulated time ${sim.now}`);
  }
  const { deadline, trucks, docks } = sim.params;
  const inside = (time: number | null): time is number =>
    time !== null && time >= from && time < to;
  const overlap = (start: number | null, end: number | null) =>
    start === null ? 0 : Math.max(0, Math.min(end ?? to, to) - Math.max(start, from));
  const ratio = (sum: number, count: number) => (count > 0 ? sum / count : null);

  let arrived = 0;
  let delivered = 0;
  let onTime = 0;
  let totalTime = 0;
  let pendingWithinDeadline = 0;
  let pendingOverdue = 0;
  for (const unit of sim.units) {
    if (inside(unit.arrivedAt)) arrived++;
    if (inside(unit.deliveredAt)) {
      const time = unit.deliveredAt - unit.arrivedAt;
      delivered++;
      totalTime += time;
      if (time < deadline) onTime++;
    }
    if (unit.arrivedAt < to && (unit.deliveredAt === null || unit.deliveredAt >= to)) {
      if (to - unit.arrivedAt < deadline) pendingWithinDeadline++;
      else pendingOverdue++;
    }
  }

  let trips = 0;
  let assignedUnits = 0;
  let warehouseWait = 0;
  let loadsStarted = 0;
  let dockWait = 0;
  let truckTime = 0;
  let dockTime = 0;
  for (const trip of sim.trips) {
    if (inside(trip.assignedAt)) {
      trips++;
      assignedUnits += trip.unitIds.length;
      for (const id of trip.unitIds) warehouseWait += trip.assignedAt - sim.units[id]!.arrivedAt;
    }
    if (inside(trip.loadingStartedAt)) {
      loadsStarted++;
      dockWait += trip.loadingStartedAt - trip.assignedAt;
    }
    dockTime += overlap(trip.loadingStartedAt, trip.departedAt);
    truckTime += overlap(trip.loadingStartedAt, trip.returnedAt);
  }

  const window = to - from;
  const share = (periods: Simulation['truckQueuePeriods']) =>
    periods.reduce((sum, period) => sum + overlap(period.from, period.to), 0) / window;

  return {
    from,
    to,
    arrived,
    delivered,
    trips,
    unitsPerTrip: ratio(assignedUnits, trips),
    totalTime: ratio(totalTime, delivered),
    warehouseWait: ratio(warehouseWait, assignedUnits),
    dockWait: ratio(dockWait, loadsStarted),
    truckUse: truckTime / (trucks * window),
    dockUse: dockTime / (docks * window),
    truckQueueShare: share(sim.truckQueuePeriods),
    dockQueueShare: share(sim.dockQueuePeriods),
    onTimeShare: ratio(onTime, delivered),
    pendingWithinDeadline,
    pendingOverdue,
  };
}
