import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runReplications } from '../src/analysis/replications.ts';
import { measure } from '../src/sim/metrics.ts';
import { createRandom } from '../src/sim/random.ts';
import { Simulation } from '../src/sim/simulation.ts';
import type { SimParams } from '../src/sim/types.ts';
import { companyIds, loadParams } from './helpers.ts';

const END = 6000;

function record(params: SimParams, seed: number, play: (sim: Simulation) => void) {
  const sim = new Simulation(params, seed);
  play(sim);
  sim.advanceTo(END);
  return { units: sim.units, trips: sim.trips, metrics: measure(sim, 1000, END) };
}

describe.each(companyIds)('%s', (id) => {
  const params = loadParams(id);
  const jump = () => {};

  it('same seed, same result', () => {
    expect(record(params, 7, jump)).toEqual(record(params, 7, jump));
  });

  it('different seed, different result', () => {
    expect(record(params, 7, jump).units).not.toEqual(record(params, 8, jump).units);
  });

  it('playback speed does not change the result', () => {
    const steady = (step: number) => (sim: Simulation) => {
      for (let t = 0; t < END; t += step) sim.advanceTo(t);
    };
    const irregular = (sim: Simulation) => {
      const random = createRandom(1);
      for (let t = 0; t < END; t += random() * 200) sim.advanceTo(t);
    };
    const expected = record(params, 7, jump);
    for (const play of [steady(0.3), steady(17), irregular]) {
      expect(record(params, 7, play)).toEqual(expected);
    }
  });

  it('adding a dock or a truck keeps the same demand and the same trip times', () => {
    const base = record(params, 7, jump);
    for (const change of [{ docks: params.docks + 1 }, { trucks: params.trucks + 1 }]) {
      const other = record({ ...params, ...change }, 7, jump);
      expect(other.units.map((u) => u.arrivedAt)).toEqual(base.units.map((u) => u.arrivedAt));
      const common = Math.min(base.trips.length, other.trips.length);
      const times = (r: typeof base) =>
        r.trips.slice(0, common).map((t) => [t.loadingTime, t.routeTime]);
      expect(times(other)).toEqual(times(base));
    }
  });

  it('replications are independent and repeatable', () => {
    const plan = { warmup: 600, horizon: 3000, replications: 5, seed: 2026 };
    const results = runReplications(params, plan);
    expect(runReplications(params, plan)).toEqual(results);
    expect(new Set(results.map((m) => m.totalTime)).size).toBe(5);
  });
});

it('the engine depends only on itself and uses no external randomness or clock', () => {
  const directory = new URL('../src/sim/', import.meta.url);
  for (const file of readdirSync(directory)) {
    const code = readFileSync(new URL(file, directory), 'utf8');
    expect(code, file).not.toMatch(/Math\.random|Date\b|performance\.|document\.|window\./);
    for (const [, path] of code.matchAll(/from '([^']+)'/g)) expect(path, file).toMatch(/^\.\//);
  }
});
