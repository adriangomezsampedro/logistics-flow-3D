import { describe, expect, it } from 'vitest';
import { measure } from '../src/sim/metrics.ts';
import { Simulation } from '../src/sim/simulation.ts';
import type { SimParams } from '../src/sim/types.ts';
import { companyIds, fixedSources, handParams, loadParams, RELEASE_RULES } from './helpers.ts';

/** Checks the whole state: each unit is in exactly one place and limits are respected. */
function checkState(sim: Simulation): void {
  const places = new Uint8Array(sim.units.length);
  const put = (unitId: number) => {
    if (!(unitId in places)) throw new Error(`Unknown unit ${unitId} at ${sim.now}`);
    places[unitId]!++;
  };

  sim.warehouse.forEach(put);
  for (const unit of sim.units) if (unit.deliveredAt !== null) put(unit.id);
  for (const truck of sim.trucks) {
    if (truck.tripId === null) continue;
    for (const id of sim.trips[truck.tripId]!.unitIds) {
      if (sim.units[id]!.deliveredAt === null) put(id);
    }
  }
  if (places.some((count) => count !== 1)) {
    throw new Error(`Unit lost or duplicated at ${sim.now}`);
  }

  const loading = sim.trucks.filter((truck) => truck.status === 'loading');
  const occupied = sim.docks.filter((trip) => trip !== null);
  if (loading.length > sim.params.docks) throw new Error(`Too many trucks loading at ${sim.now}`);
  expect(occupied.sort()).toEqual(loading.map((truck) => truck.tripId).sort());
  if (occupied.length < sim.docks.length && sim.dockQueue.length > 0) {
    throw new Error(`Truck waiting beside a free dock at ${sim.now}`);
  }
}

describe.each(companyIds)('%s', (id) => {
  const base = loadParams(id);
  const cases: [string, SimParams][] = [
    ['its own settings', base],
    ...RELEASE_RULES.map((release): [string, SimParams] => [release.kind, { ...base, release }]),
    ['one dock, overloaded', { ...base, docks: 1, ratePerHour: base.ratePerHour * 3 }],
    ['one truck', { ...base, trucks: 1 }],
  ];

  // The whole state is checked after every event, which can be slow on a busy computer.
  it.each(cases)('never loses units or exceeds the docks: %s', (_, params) => {
    for (const seed of [1, 2, 3]) {
      const sim = new Simulation(params, seed);
      while (sim.now < 3000 && sim.step()) checkState(sim);

      for (const trip of sim.trips) {
        expect(trip.unitIds.length).toBeGreaterThan(0);
        expect(trip.unitIds.length).toBeLessThanOrEqual(params.capacity);
      }
      // Units leave the warehouse in arrival order, each on exactly one trip.
      const assigned = sim.trips.flatMap((trip) => trip.unitIds);
      expect(assigned).toEqual(assigned.map((_, i) => i));

      // Docks are first come, first served: loading starts in assignment order.
      const starts = sim.trips.map((trip) => trip.loadingStartedAt ?? Infinity);
      expect(starts.every((start, i) => i === 0 || start >= starts[i - 1]!)).toBe(true);

      const m = measure(sim, 0, sim.now);
      const pending = m.pendingWithinDeadline + m.pendingOverdue;
      expect(m.delivered + pending).toBe(m.arrived);
      expect(m.truckUse).toBeLessThanOrEqual(1);
      expect(m.dockUse).toBeLessThanOrEqual(1);
    }
  }, 60_000);
});

it('delivers every unit once arrivals stop', () => {
  const arrivals = Array.from({ length: 101 }, (_, i) => i * 7);
  const params = handParams({ release: { kind: 'full_or_max_wait', maxWait: 45 } });
  const sim = new Simulation(params, fixedSources(arrivals, 30, 60));
  while (sim.step());
  expect(sim.units).toHaveLength(101);
  expect(sim.units.every((unit) => unit.deliveredAt !== null)).toBe(true);
  expect(sim.trucks.every((truck) => truck.status === 'idle')).toBe(true);
});
