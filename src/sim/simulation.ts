import { EventQueue } from './eventQueue.ts';
import { createRandomSources } from './random.ts';
import type { Interval, SimParams, Sources, Trip, Truck, Unit } from './types.ts';

type SimEvent =
  | { type: 'delivery'; unitId: number }
  | { type: 'loading_done'; tripId: number }
  | { type: 'return'; tripId: number }
  | { type: 'arrival' }
  | { type: 'schedule'; day: number; index: number }
  | { type: 'max_wait' };

/** Order of events that happen at exactly the same time (see docs/MODEL.md, section 8). */
const RANK: Record<SimEvent['type'], number> = {
  delivery: 0,
  loading_done: 1,
  return: 2,
  arrival: 3,
  schedule: 4,
  max_wait: 5,
};

/**
 * Discrete-event simulation of one depot. It keeps a full record of units and
 * trips; indicators are calculated from that record in metrics.ts.
 */
export class Simulation {
  readonly params: SimParams;
  readonly units: Unit[] = [];
  readonly trips: Trip[] = [];
  readonly trucks: Truck[];
  /** Trip loading at each dock, or null if the dock is free. */
  readonly docks: (number | null)[];
  /** Units waiting in the warehouse, oldest first. */
  readonly warehouse: number[] = [];
  /** Trips waiting for a dock, first come, first served. */
  readonly dockQueue: number[] = [];
  /** Periods when a load was due and no truck was free. */
  readonly truckQueuePeriods: Interval[] = [];
  /** Periods when at least one truck was waiting for a dock. */
  readonly dockQueuePeriods: Interval[] = [];

  private clock = 0;
  private readonly events = new EventQueue<SimEvent>();
  private readonly sources: Sources;
  /** Longest idle first. */
  private readonly idleTrucks: number[];
  /** Units at the front of the warehouse released by the fixed schedule. */
  private released = 0;

  constructor(params: SimParams, source: number | Sources) {
    this.params = params;
    this.sources = typeof source === 'number' ? createRandomSources(params, source) : source;
    this.trucks = Array.from({ length: params.trucks }, (_, id) => ({
      id,
      status: 'idle' as const,
      tripId: null,
    }));
    this.idleTrucks = this.trucks.map((truck) => truck.id);
    this.docks = Array.from({ length: params.docks }, () => null);
    this.scheduleArrival();
    if (params.release.kind === 'fixed_schedule') this.scheduleRelease(0, 0);
  }

  get now(): number {
    return this.clock;
  }

  /**
   * Processes every event up to `time`. The step size only decides when the
   * result is seen, never what happens, so playback speed cannot change it.
   */
  advanceTo(time: number): void {
    for (let next = this.events.peek(); next && next.time <= time; next = this.events.peek()) {
      this.step();
    }
    if (time > this.clock) this.clock = time;
  }

  /** Processes one event. Returns false if none is left. */
  step(): boolean {
    const event = this.events.pop();
    if (!event) return false;
    this.clock = event.time;
    this.handle(event.data);
    this.dispatch();
    this.track(this.truckQueuePeriods, this.isLoadDue());
    this.track(this.dockQueuePeriods, this.dockQueue.length > 0);
    return true;
  }

  private handle(event: SimEvent): void {
    switch (event.type) {
      case 'arrival': {
        const unit: Unit = {
          id: this.units.length,
          arrivedAt: this.clock,
          tripId: null,
          deliveredAt: null,
        };
        this.units.push(unit);
        this.warehouse.push(unit.id);
        const { release } = this.params;
        if (release.kind === 'full_or_max_wait') {
          this.schedule(unit.arrivedAt + release.maxWait, { type: 'max_wait' });
        }
        this.scheduleArrival();
        break;
      }
      case 'schedule':
        this.released = this.warehouse.length;
        this.scheduleRelease(event.day, event.index + 1);
        break;
      case 'max_wait':
        break; // Only wakes up dispatch(), which checks the rule.
      case 'loading_done': {
        const trip = this.trips[event.tripId]!;
        trip.departedAt = this.clock;
        this.trucks[trip.truckId]!.status = 'on_route';
        this.docks[trip.dockId!] = null;
        trip.unitIds.forEach((unitId, i) => {
          const share = (i + 1) / (trip.unitIds.length + 1);
          this.schedule(this.clock + trip.routeTime * share, { type: 'delivery', unitId });
        });
        this.schedule(this.clock + trip.routeTime, { type: 'return', tripId: trip.id });
        break;
      }
      case 'delivery':
        this.units[event.unitId]!.deliveredAt = this.clock;
        break;
      case 'return': {
        const trip = this.trips[event.tripId]!;
        trip.returnedAt = this.clock;
        const truck = this.trucks[trip.truckId]!;
        truck.status = 'idle';
        truck.tripId = null;
        this.idleTrucks.push(truck.id);
        break;
      }
    }
  }

  private isLoadDue(): boolean {
    const { release, capacity } = this.params;
    const oldest = this.warehouse[0];
    if (oldest === undefined) return false;
    switch (release.kind) {
      case 'full':
        return this.warehouse.length >= capacity;
      case 'full_or_max_wait':
        return (
          this.warehouse.length >= capacity ||
          this.clock >= this.units[oldest]!.arrivedAt + release.maxWait
        );
      case 'fixed_schedule':
        return this.released > 0;
    }
  }

  /** Gives due loads to free trucks, then free docks to waiting trucks. */
  private dispatch(): void {
    while (this.idleTrucks.length > 0 && this.isLoadDue()) this.assignTruck();
    while (this.dockQueue.length > 0) {
      const dockId = this.docks.indexOf(null);
      if (dockId === -1) break;
      this.startLoading(this.trips[this.dockQueue.shift()!]!, dockId);
    }
  }

  private assignTruck(): void {
    const { capacity, release } = this.params;
    const eligible = release.kind === 'fixed_schedule' ? this.released : this.warehouse.length;
    const unitIds = this.warehouse.splice(0, Math.min(capacity, eligible));
    if (release.kind === 'fixed_schedule') this.released -= unitIds.length;

    const truck = this.trucks[this.idleTrucks.shift()!]!;
    const times = this.sources.nextTrip();
    const trip: Trip = {
      id: this.trips.length,
      truckId: truck.id,
      unitIds,
      assignedAt: this.clock,
      loadingTime: times.loading,
      routeTime: times.route,
      dockId: null,
      loadingStartedAt: null,
      departedAt: null,
      returnedAt: null,
    };
    this.trips.push(trip);
    for (const id of unitIds) this.units[id]!.tripId = trip.id;
    truck.status = 'waiting_for_dock';
    truck.tripId = trip.id;
    this.dockQueue.push(trip.id);
  }

  private startLoading(trip: Trip, dockId: number): void {
    this.docks[dockId] = trip.id;
    trip.dockId = dockId;
    trip.loadingStartedAt = this.clock;
    this.trucks[trip.truckId]!.status = 'loading';
    this.schedule(this.clock + trip.loadingTime, { type: 'loading_done', tripId: trip.id });
  }

  private scheduleArrival(): void {
    const time = this.sources.nextArrival();
    if (time !== null) this.schedule(time, { type: 'arrival' });
  }

  private scheduleRelease(day: number, index: number): void {
    if (this.params.release.kind !== 'fixed_schedule') return;
    const { times } = this.params.release;
    if (index >= times.length) {
      day += 1;
      index = 0;
    }
    this.schedule(day * this.params.dayLength + times[index]!, { type: 'schedule', day, index });
  }

  private schedule(time: number, event: SimEvent): void {
    this.events.push(time, RANK[event.type], event);
  }

  /** Opens or closes the last period, dropping those with zero length. */
  private track(periods: Interval[], active: boolean): void {
    const last = periods.at(-1);
    const open = last !== undefined && last.to === null;
    if (active && !open) {
      periods.push({ from: this.clock, to: null });
    } else if (!active && open) {
      if (last.from === this.clock) periods.pop();
      else last.to = this.clock;
    }
  }
}
