import { describe, expect, it } from 'vitest';
import { estimate, tQuantile975 } from '../src/analysis/statistics.ts';
import { measure } from '../src/sim/metrics.ts';
import { createRandom, sampleExponential, sampleLognormal } from '../src/sim/random.ts';
import { Simulation } from '../src/sim/simulation.ts';
import { companyIds, handParams, loadParams } from './helpers.ts';

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Two independent measurements: L by looking at the live state, W from the unit records. */
describe.each(companyIds)("Little's law: %s", (id) => {
  const params = loadParams(id);
  const warmup = 5000;
  const end = warmup + 200_000;
  const sim = new Simulation(params, 11);
  sim.advanceTo(warmup);

  const inSystem: number[] = [];
  const waitingTrucks: number[] = [];
  for (let t = warmup; t < end; t += 5) {
    sim.advanceTo(t);
    const aboard = sim.trucks.reduce((sum, truck) => {
      if (truck.tripId === null) return sum;
      const { unitIds } = sim.trips[truck.tripId]!;
      return sum + unitIds.filter((unit) => sim.units[unit]!.deliveredAt === null).length;
    }, 0);
    inSystem.push(sim.warehouse.length + aboard);
    waitingTrucks.push(sim.dockQueue.length);
  }
  sim.advanceTo(end);
  const m = measure(sim, warmup, end);

  it('units in the system = arrival rate x total time', () => {
    const expected = (params.ratePerHour / 60) * m.totalTime!;
    expect(Math.abs(average(inSystem) / expected - 1)).toBeLessThan(0.03);
  });

  it('trucks waiting for a dock = trip rate x dock wait', () => {
    const expected = (m.trips / (end - warmup)) * m.dockWait!;
    expect(Math.abs(average(waitingTrucks) - expected)).toBeLessThan(0.01);
  });
});

it('matches the exact waiting time of an M/G/1 queue (Pollaczek-Khinchine)', () => {
  // One truck, one unit per trip: the truck is a single server with service = loading + route.
  const loading = { mean: 10, cv: 0.3 };
  const route = { mean: 20, cv: 0.2 };
  const ratePerHour = 1.4; // 70 % utilisation
  const params = handParams({ trucks: 1, capacity: 1, ratePerHour, loading, route });
  const waits = Array.from({ length: 10 }, (_, seed) => {
    const sim = new Simulation(params, seed);
    sim.advanceTo(205_000);
    return measure(sim, 5000, 205_000).warehouseWait!;
  });
  const secondMoment = 30 ** 2 + (10 * 0.3) ** 2 + (20 * 0.2) ** 2;
  const exact = ((ratePerHour / 60) * secondMoment) / (2 * (1 - 0.7));
  expect(Math.abs(average(waits) / exact - 1)).toBeLessThan(0.05);
});

describe('random draws', () => {
  const N = 200_000;

  it('lognormal times are positive with the configured mean and variation', () => {
    const random = createRandom(5);
    const values = Array.from({ length: N }, () => sampleLognormal(random, { mean: 45, cv: 0.3 }));
    const mean = average(values);
    const sd = Math.sqrt(average(values.map((v) => (v - mean) ** 2)));
    expect(Math.min(...values.slice(0, 50_000))).toBeGreaterThan(0);
    expect(mean).toBeCloseTo(45, 0);
    expect(sd / mean).toBeCloseTo(0.3, 2);
  });

  it('cv = 0 gives a constant time', () => {
    expect(sampleLognormal(createRandom(5), { mean: 45, cv: 0 })).toBe(45);
  });

  it('exponential gaps have the configured mean', () => {
    const random = createRandom(6);
    const values = Array.from({ length: N }, () => sampleExponential(random, 6));
    expect(average(values)).toBeCloseTo(6, 1);
  });

  it('an hourly profile moves demand between hours without changing the total', () => {
    const hourlyProfile = [0, 2, 1, 1, 1, 1, 1, 1, 1, 1];
    const sim = new Simulation(handParams({ ratePerHour: 20, hourlyProfile, trucks: 30 }), 3);
    const days = 500;
    sim.advanceTo(days * 600);
    const perHour = hourlyProfile.map(() => 0);
    for (const unit of sim.units) perHour[Math.floor((unit.arrivedAt % 600) / 60)]! += 1 / days;
    expect(perHour[0]).toBe(0);
    expect(perHour[1]! / 40).toBeCloseTo(1, 1);
    expect(perHour[5]! / 20).toBeCloseTo(1, 1);
    expect(sim.units.length / (days * 10) / 20).toBeCloseTo(1, 1);
  });
});

it('calculates a 95 % confidence interval', () => {
  expect(tQuantile975(9)).toBeCloseTo(2.262, 2);
  expect(tQuantile975(29)).toBeCloseTo(2.045, 3);
  // 1..10: mean 5.5, standard deviation 3.0277
  const { mean, halfWidth } = estimate([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(mean).toBe(5.5);
  expect(halfWidth).toBeCloseTo((2.262 * 3.0277) / Math.sqrt(10), 2);
});
