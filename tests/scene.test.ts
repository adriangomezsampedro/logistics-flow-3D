import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLayout, truckView, type Pose } from '../src/scene/layout.ts';
import { QualityControl } from '../src/scene/quality.ts';
import { Simulation } from '../src/sim/simulation.ts';
import { companyIds, fixedSources, handParams, loadParams } from './helpers.ts';

const distance = (a: Pose, b: Pose) => Math.hypot(a.x - b.x, a.z - b.z);
/** Trucks are 1.6 wide and 4 long, all parked in the same direction. */
const overlaps = (a: Pose, b: Pose) => Math.abs(a.x - b.x) < 2 && Math.abs(a.z - b.z) < 4.2;

describe('layout', () => {
  const sizes = [
    { docks: 1, trucks: 1, capacity: 1 },
    { docks: 3, trucks: 5, capacity: 6 },
    { docks: 1, trucks: 4, capacity: 12 },
    { docks: 1, trucks: 30, capacity: 40 },
    { docks: 12, trucks: 30, capacity: 6 },
    { docks: 12, trucks: 1, capacity: 6 },
  ];

  it.each(sizes)('fits any size: %j', (size) => {
    const layout = createLayout(size);
    expect(layout.docks).toHaveLength(size.docks);
    expect(layout.parking).toHaveLength(size.trucks);
    expect(layout.queue).toHaveLength(Math.max(0, size.trucks - size.docks));

    const places = [...layout.docks, ...layout.parking, ...layout.queue];
    places.forEach((a, i) => {
      for (const b of places.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
      // Inside the road, which is 1.3 wide on each side.
      expect(Math.abs(a.x) + 0.8).toBeLessThan(layout.halfWidth - 1.3);
      expect(a.z + 2).toBeLessThan(layout.front - 1.3);
      expect(a.z - 2).toBeGreaterThan(layout.back + 1.3);
    });
    const { x, width } = layout.warehouse;
    for (const { x: parked, z } of layout.parking) {
      if (z - 2 < 0) expect(parked - 0.8).toBeGreaterThan(x + width / 2);
    }
  });

  it('has a closed road without jumps', () => {
    const { road, halfWidth, front, back } = createLayout({ docks: 3, trucks: 5, capacity: 6 });
    expect(distance(road(0), road(1))).toBeLessThan(1e-9);
    const steps = 1000;
    const lengths = Array.from({ length: steps }, (_, i) =>
      distance(road(i / steps), road((i + 1) / steps)),
    );
    expect(Math.max(...lengths) / Math.min(...lengths)).toBeLessThan(1.05);
    for (let i = 0; i < steps; i++) {
      const { x, z } = road(i / steps);
      expect(Math.abs(x)).toBeLessThanOrEqual(halfWidth + 1e-9);
      expect(z).toBeLessThanOrEqual(front + 1e-9);
      expect(z).toBeGreaterThanOrEqual(back - 1e-9);
    }
  });
});

describe('trucks in the scene', () => {
  it('a full load is delivered when passing each destination', () => {
    const capacity = 6;
    const params = handParams({ trucks: 1, capacity, route: { mean: 60, cv: 0 } });
    const sim = new Simulation(params, fixedSources([0, 1, 2, 3, 4, 5], 30, 60));
    const layout = createLayout(params);
    // Loading from 5 to 35, then a delivery every 60 / 7 min.
    layout.destinations.forEach((destination, i) => {
      sim.advanceTo(35 + (60 * (i + 1)) / (capacity + 1) + 1e-6);
      const { pose, load } = truckView(layout, sim, 0);
      expect(distance(pose, destination)).toBeCloseTo(3.2, 2);
      expect(load).toBeCloseTo((capacity - i - 1) / capacity);
    });
  });

  it.each(companyIds)('shows each truck where the simulation says: %s', (id) => {
    const base = loadParams(id);
    // Few docks and high demand, so that every state appears.
    const params = { ...base, docks: 1, trucks: base.trucks + 2, ratePerHour: base.ratePerHour * 2 };
    const layout = createLayout(params);
    const sim = new Simulation(params, 1);
    const seen = new Set<string>();
    for (let t = 0; t < 3000; t += 3) {
      sim.advanceTo(t);
      const standing: Pose[] = [];
      for (const truck of sim.trucks) {
        const { pose, load } = truckView(layout, sim, truck.id);
        seen.add(truck.status);
        expect(Number.isFinite(pose.x + pose.z + pose.heading)).toBe(true);
        expect(load).toBeGreaterThanOrEqual(0);
        expect(load).toBeLessThanOrEqual(1);
        if (truck.status === 'idle') expect(pose).toBe(layout.parking[truck.id]);
        if (truck.status === 'loading') expect(layout.docks).toContain(pose);
        if (truck.status === 'waiting_for_dock') expect(layout.queue).toContain(pose);
        if (truck.status !== 'on_route') standing.push(pose);
      }
      expect(new Set(standing).size).toBe(standing.length);
    }
    expect([...seen].sort()).toContain('waiting_for_dock');
    expect(seen.size).toBeGreaterThanOrEqual(3);

    // Looking at the simulation does not change it.
    const unseen = new Simulation(params, 1);
    unseen.advanceTo(sim.now);
    expect(sim.trips).toEqual(unseen.trips);
  });
});

describe('adaptive quality', () => {
  /** Level after 500 frames, when each level has these frame times in ms. */
  const settle = (times: number[]) => {
    const quality = new QualityControl(times.length);
    for (let i = 0; i < 500; i++) quality.add(times[quality.level]! / 1000);
    return quality.level;
  };

  it('keeps the best level when it is fast enough', () => {
    expect(settle([16.7, 10, 5])).toBe(0);
  });

  it('goes down only as far as needed', () => {
    expect(settle([40, 20, 10])).toBe(1);
    expect(settle([80, 60, 40])).toBe(2);
  });

  it('returns to the best level when lowering it does not help', () => {
    expect(settle([33.3, 33.3, 33.3])).toBe(0);
  });

  it('stays at the lowest level on a very slow device', () => {
    expect(settle([100, 95, 95])).toBe(2);
  });
});

it('the scene does not depend on the panel or on company files', () => {
  const directory = new URL('../src/scene/', import.meta.url);
  for (const file of readdirSync(directory)) {
    const code = readFileSync(new URL(file, directory), 'utf8');
    expect(code, file).not.toMatch(/from '\.\.\/(ui|config|analysis)\//);
  }
});
