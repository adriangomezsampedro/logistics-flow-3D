/** Engine inputs and records. All times are in minutes of operating time. */

export type ReleaseRule =
  | { kind: 'full' }
  | { kind: 'full_or_max_wait'; maxWait: number }
  /** `times` are minutes after opening, in increasing order. */
  | { kind: 'fixed_schedule'; times: readonly number[] };

export interface TimeDistribution {
  mean: number;
  /** Standard deviation / mean. */
  cv: number;
}

export interface SimParams {
  docks: number;
  trucks: number;
  capacity: number;
  ratePerHour: number;
  /** One multiplier per operating hour, or null for a constant rate. */
  hourlyProfile: readonly number[] | null;
  dayLength: number;
  loading: TimeDistribution;
  route: TimeDistribution;
  deadline: number;
  release: ReleaseRule;
}

/** Where arrivals and durations come from: random streams, or fixed values in tests. */
export interface Sources {
  /** Absolute time of the next arrival, never decreasing; null when there are no more. */
  nextArrival(): number | null;
  /** Durations of the next trip. Called once per trip, in assignment order. */
  nextTrip(): { loading: number; route: number };
}

export interface Unit {
  readonly id: number;
  readonly arrivedAt: number;
  tripId: number | null;
  deliveredAt: number | null;
}

export interface Trip {
  readonly id: number;
  readonly truckId: number;
  readonly unitIds: readonly number[];
  readonly assignedAt: number;
  readonly loadingTime: number;
  readonly routeTime: number;
  dockId: number | null;
  loadingStartedAt: number | null;
  departedAt: number | null;
  returnedAt: number | null;
}

export type TruckStatus = 'idle' | 'waiting_for_dock' | 'loading' | 'on_route';

export interface Truck {
  readonly id: number;
  status: TruckStatus;
  tripId: number | null;
}

/** `to` is null while the interval is still open. */
export interface Interval {
  from: number;
  to: number | null;
}
