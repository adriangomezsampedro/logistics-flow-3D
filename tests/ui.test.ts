import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectBottleneck } from '../src/analysis/bottleneck.ts';
import { runReplications } from '../src/analysis/replications.ts';
import { toRunPlan, toSimParams } from '../src/config/params.ts';
import { validateConfig } from '../src/config/validate.ts';
import { demandRange, resourceRange } from '../src/ui/controls.ts';
import { Playback, SPEEDS } from '../src/ui/playback.ts';
import {
  assumptionRows,
  bottleneckText,
  capacityText,
  clockLabel,
  modelNotes,
  releaseText,
} from '../src/ui/texts.ts';
import { companyIds, loadConfig, readRaw } from './helpers.ts';

const open = (id: string) => {
  const config = loadConfig(id);
  const params = toSimParams(config);
  const plan = toRunPlan(config);
  return { config, params, plan, playback: new Playback(params, plan) };
};

describe.each(companyIds)('playback: %s', (id) => {
  it('ends with the same result as the first replication, at any speed', () => {
    const { params, plan, playback } = open(id);
    const [expected] = runReplications(params, { ...plan, replications: 1 });
    playback.skipToEnd();
    expect(playback.wholeRun()).toEqual(expected);

    for (const speed of SPEEDS) {
      const watched = open(id).playback;
      watched.speed = speed;
      watched.playing = true;
      while (watched.playing) watched.tick(1 / 60);
      expect(watched.finished).toBe(true);
      expect(watched.wholeRun()).toEqual(expected);
    }
  });

  it('gives the same state whether a setting is changed before or during the run', () => {
    const { params, plan, playback } = open(id);
    const changed = { ...params, trucks: params.trucks + 1 };
    playback.playing = true;
    playback.tick(20);
    const { now } = playback;
    playback.setParams(changed);
    expect(playback.now).toBe(now);

    const fromStart = new Playback(changed, plan);
    fromStart.playing = true;
    fromStart.tick(20);
    expect(playback.sim.trips).toEqual(fromStart.sim.trips);
  });

  it('does nothing while paused, and restarts after the warm-up', () => {
    const { plan, playback } = open(id);
    playback.tick(10);
    expect(playback.now).toBe(plan.warmup);
    expect(playback.wholeRun()).toBeNull();
    playback.skipToEnd();
    playback.restart();
    expect(playback.now).toBe(plan.warmup);
  });
});

describe('texts', () => {
  it('uses the words of each company', () => {
    expect(releaseText(loadConfig('urban-delivery'))).toBe(
      'Trucks are loaded when 6 orders are waiting, or when the oldest has waited 45 min.',
    );
    expect(releaseText(loadConfig('screw-supplier'))).toBe(
      'Vans are loaded only when 12 boxes are waiting.',
    );
  });

  it('builds the bottleneck message from the result', () => {
    const config = loadConfig('screw-supplier');
    const text = (dockUse: number, dockQueueShare: number) =>
      bottleneckText(
        config,
        detectBottleneck(
          { dockUse, dockQueueShare, truckUse: 0.7, truckQueueShare: 0 },
          { occupancy: 0.85, queueShare: 0.1 },
        ),
        240,
      );
    expect(text(0.9, 0.3)).toBe(
      'Docks limit the flow: 90% in use, and at least one van was waiting for a dock during 30% of the last 4 h.',
    );
    expect(text(0.6, 0.3)).toBe('No resource limited the flow in the last 4 h.');
  });

  it('warns only when demand is near the limit', () => {
    const { config, params } = open('urban-delivery');
    expect(capacityText(config, params)).toBeNull();
    expect(capacityText(config, { ...params, ratePerHour: 13 })).toContain('With so little margin');
    expect(capacityText(config, { ...params, ratePerHour: 14 })).toBe(
      'Demand is 105% of the most that 5 trucks can handle (13.3 orders per hour). The backlog keeps growing, so the averages depend on how long the run lasts.',
    );
    expect(capacityText(config, { ...params, docks: 1 })).toContain('1 dock can handle');
  });

  it('shows operating days and clock times', () => {
    const config = loadConfig('urban-delivery'); // 08:00 to 20:00
    expect(clockLabel(config, 0)).toBe('Day 1, 08:00');
    expect(clockLabel(config, 719)).toBe('Day 1, 19:59');
    expect(clockLabel(config, 720)).toBe('Day 2, 08:00');
  });

  it.each(companyIds)('explains every data point: %s', (id) => {
    const config = loadConfig(id);
    const { scenarios: _, ...base } = config;
    const points = JSON.stringify(base).match(/"source":/g)!.length;
    const rows = assumptionRows(config);
    expect(rows).toHaveLength(points);
    for (const row of rows) expect(Object.values(row).every((text) => text !== '')).toBe(true);
  });

  it('explains the optional fields too', () => {
    const raw = structuredClone(readRaw('urban-delivery')) as Record<string, any>;
    const point = { source: 'assumed', note: 'Test' };
    raw.release = { rule: 'fixed_schedule', times: { value: [0, 90], unit: 'min', ...point } };
    raw.demand.hourlyProfile = { value: Array(12).fill(1), unit: 'multiplier', ...point };
    const result = validateConfig(raw);
    if (!result.ok) throw new Error(result.errors.join());
    expect(releaseText(result.config)).toBe('Trucks are loaded at fixed times: 08:00, 09:30.');
    expect(assumptionRows(result.config).map((row) => row.value)).toContain('08:00, 09:30');
    expect(modelNotes(result.config).length).toBeGreaterThan(0);
  });
});

describe('control ranges', () => {
  it('always include the base value as an exact step', () => {
    for (const base of [0.3, 2, 7.5, 10, 21, 33.3, 250, 1000]) {
      const { min, max, step } = demandRange(base);
      const steps = (base - min) / step;
      expect(min).toBeGreaterThan(0);
      expect(max).toBeGreaterThan(base);
      expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-6);
    }
  });

  it('respect the limits of the file format', () => {
    expect(resourceRange(1, 12)).toEqual({ min: 1, max: 4, step: 1 });
    expect(resourceRange(10, 12)).toEqual({ min: 1, max: 12, step: 1 });
  });
});

it('no company data is written in the source code', () => {
  const root = new URL('../src/', import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  const words = companyIds.flatMap((id) => {
    const { company, terms } = loadConfig(id);
    // "truck" is also the technical name of the resource, so it is not checked.
    return [company.name, company.question, terms.destination.singular, terms.unit.singular];
  });
  for (const file of files) {
    const code = readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8');
    const strings = code.match(/'[^'\n]*'|`[^`]*`/g) ?? [];
    for (const word of words) {
      const used = strings.filter((text) => new RegExp(`\\b${word.replace(/[?]/g, '\\?')}\\b`).test(text));
      expect(used, `${file}: ${word}`).toEqual([]);
    }
  }
});
