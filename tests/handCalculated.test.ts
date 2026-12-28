import { describe, expect, it } from 'vitest';
import { measure } from '../src/sim/metrics.ts';
import { Simulation } from '../src/sim/simulation.ts';
import { fixedSources, handParams } from './helpers.ts';

/**
 * 1 dock, 2 trucks, 2 units per truck, loading 30 min, route 60 min, deadline 75 min.
 * Units arrive at 0, 10, 20, 30, 40 and 50. Deliveries at 1/3 and 2/3 of the route.
 *
 * Trip  Due  Truck  Dock  Departs  Delivers   Returns
 *  0    10    10     10     40      60,  80     100
 *  1    30    30     40     70      90, 110     130    waits 10 min for the dock
 *  2    50   100    100    130     150, 170     190    waits 50 min for a truck
 */
describe('small case calculated by hand', () => {
  const run = (until: number) => {
    const sim = new Simulation(handParams(), fixedSources([0, 10, 20, 30, 40, 50], 30, 60));
    sim.advanceTo(until);
    return sim;
  };

  it('reproduces the timetable', () => {
    const sim = run(200);
    expect(
      sim.trips.map((t) => [t.assignedAt, t.loadingStartedAt, t.departedAt, t.returnedAt]),
    ).toEqual([
      [10, 10, 40, 100],
      [30, 40, 70, 130],
      [100, 100, 130, 190],
    ]);
    expect(sim.units.map((unit) => unit.deliveredAt)).toEqual([60, 80, 90, 110, 150, 170]);
  });

  it('reproduces the indicators', () => {
    const m = measure(run(200), 0, 200);
    expect(m.totalTime).toBeCloseTo((60 + 70 + 70 + 80 + 110 + 120) / 6);
    expect(m.warehouseWait).toBeCloseTo((10 + 0 + 10 + 0 + 60 + 50) / 6);
    expect(m.dockWait).toBeCloseTo(10 / 3);
    expect(m.truckUse).toBeCloseTo(270 / 400);
    expect(m.dockUse).toBeCloseTo(90 / 200);
    expect(m.truckQueueShare).toBeCloseTo(50 / 200);
    expect(m.dockQueueShare).toBeCloseTo(10 / 200);
    expect(m.onTimeShare).toBeCloseTo(3 / 6);
    expect(m.pendingWithinDeadline + m.pendingOverdue).toBe(0);
  });

  it('splits pending units by deadline', () => {
    // At 120 the units from 40 and 50 are pending, 80 and 70 min old.
    const m = measure(run(120), 0, 120);
    expect(m.delivered).toBe(4);
    expect(m.pendingOverdue).toBe(1);
    expect(m.pendingWithinDeadline).toBe(1);
  });

  it('gives the same past window after the clock has moved on', () => {
    expect(measure(run(200), 0, 120)).toEqual(measure(run(120), 0, 120));
  });

  it('counts a delivery exactly at the deadline as late', () => {
    const sim = new Simulation(handParams({ deadline: 60 }), fixedSources([0, 10], 30, 60));
    sim.advanceTo(200);
    // Total times are 60 and 70 min.
    expect(measure(sim, 0, 200).onTimeShare).toBe(0);
  });
});

describe('release rules', () => {
  const trips = (release: Parameters<typeof handParams>[0], arrivals: number[], until: number) => {
    const sim = new Simulation(handParams(release), fixedSources(arrivals, 30, 60));
    sim.advanceTo(until);
    return sim.trips.map((trip) => [trip.assignedAt, trip.unitIds.length]);
  };

  it('full: waits for a full load', () => {
    expect(trips({ release: { kind: 'full' } }, [0, 90, 95], 1000)).toEqual([[90, 2]]);
  });

  it('full_or_max_wait: leaves when full or when the oldest unit has waited enough', () => {
    const release = { kind: 'full_or_max_wait', maxWait: 45 } as const;
    expect(trips({ release }, [0, 100, 110], 1000)).toEqual([
      [45, 1],
      [110, 2],
    ]);
  });

  it('full_or_max_wait: a late truck also takes units that arrived later', () => {
    const release = { kind: 'full_or_max_wait', maxWait: 45 } as const;
    // The only truck is away from 45 to 135. The unit from 50 is due at 95; 120 joins it.
    expect(trips({ release, trucks: 1 }, [0, 50, 120], 1000)).toEqual([
      [45, 1],
      [135, 2],
    ]);
  });

  it('fixed_schedule: releases everything waiting and repeats every day', () => {
    const release = { kind: 'fixed_schedule', times: [60, 300] } as const;
    // Three units need two trucks. The unit at exactly 300 is included.
    // The unit at 310 waits for the first departure of the next day (600 + 60).
    expect(trips({ release }, [0, 10, 20, 300, 310], 1000)).toEqual([
      [60, 2],
      [60, 1],
      [300, 1],
      [660, 1],
    ]);
  });

  it('fixed_schedule: later arrivals wait for the next time even if a truck is free', () => {
    const release = { kind: 'fixed_schedule', times: [60, 300] } as const;
    expect(trips({ release }, [0, 61], 299)).toEqual([[60, 1]]);
  });
});
