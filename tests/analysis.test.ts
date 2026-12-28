import { describe, expect, it } from 'vitest';
import { compare, compareScenarios, summarise } from '../src/analysis/comparison.ts';
import { diagnose, type Diagnosis } from '../src/analysis/diagnosis.ts';
import { runReplications } from '../src/analysis/replications.ts';
import { applyScenario, toRunPlan, toSimParams, toThresholds } from '../src/config/params.ts';
import type { ScenarioKey } from '../src/config/types.ts';
import type { Metrics } from '../src/sim/metrics.ts';
import {
  diagnosisTexts,
  formatChange,
  formatEstimate,
  scenarioTexts,
} from '../src/ui/analysisTexts.ts';
import { overridesText } from '../src/ui/texts.ts';
import { loadConfig } from './helpers.ts';

const company = (id: string) => {
  const config = loadConfig(id);
  const scenario = (key: ScenarioKey) => toSimParams(applyScenario(config, key));
  return {
    config,
    base: toSimParams(config),
    scenarios: { reference: scenario('reference'), a: scenario('a'), b: scenario('b') },
    plan: toRunPlan(config),
    thresholds: toThresholds(config),
  };
};
const urban = company('urban-delivery');
const screws = company('screw-supplier');

const metrics = (values: Partial<Metrics>[]) => values as Metrics[];
const series = (pick: (k: number) => Partial<Metrics>) =>
  metrics(Array.from({ length: 30 }, (_, k) => ({ pendingWithinDeadline: 0, pendingOverdue: 0, ...pick(k) })));

describe('paired comparison', () => {
  it('uses the difference of each pair, not of the averages', () => {
    // Very different runs, but the change always saves 1 or 2 min.
    const before = series((k) => ({ totalTime: 100 + 10 * k }));
    const after = series((k) => ({ totalTime: 100 + 10 * k - (k % 2 ? 1 : 2) }));
    const { difference, verdict } = compare(before, after).totalTime!;
    expect(difference.mean).toBeCloseTo(-1.5);
    // Standard deviation of alternating 1 and 2: 0.5 x sqrt(30 / 29); t = 2.045
    expect(difference.halfWidth).toBeCloseTo((2.045 * 0.5 * Math.sqrt(30 / 29)) / Math.sqrt(30), 3);
    expect(verdict).toBe('better');
    expect(summarise(before).totalTime!.halfWidth).toBeGreaterThan(30);
  });

  it('knows which direction is better for each indicator', () => {
    const low = series(() => ({ totalTime: 1, dockWait: 1, truckUse: 0.1, onTimeShare: 0.1 }));
    const high = series(() => ({ totalTime: 2, dockWait: 2, truckUse: 0.2, onTimeShare: 0.2 }));
    const changes = compare(low, high);
    expect(changes.totalTime!.verdict).toBe('worse');
    expect(changes.dockWait!.verdict).toBe('worse');
    expect(changes.truckUse!.verdict).toBe('neutral');
    expect(changes.onTimeShare!.verdict).toBe('better');
  });

  it('is unclear when the interval includes zero', () => {
    const before = series(() => ({ totalTime: 100 }));
    const after = series((k) => ({ totalTime: 100 + (k % 2 ? 5 : -4) }));
    expect(compare(before, after).totalTime!.verdict).toBe('unclear');
    expect(compare(before, before).totalTime!.verdict).toBe('unclear');
  });

  it('gives no result if a run has no data', () => {
    const before = series(() => ({ totalTime: 100 }));
    const after = series((k) => ({ totalTime: k === 3 ? null : 90 }));
    expect(compare(before, after).totalTime).toBeNull();
    expect(summarise(after).totalTime).toBeNull();
    expect(formatEstimate('totalTime', null)).toBe('–');
  });
});

describe('scenarios', () => {
  it('urban delivery: the truck is better than the dock', () => {
    const result = compareScenarios(urban.scenarios, urban.plan);
    expect(result.bMinusA.totalTime!.verdict).toBe('better');
    expect(scenarioTexts(urban.config, result).headline).toBe('Better option: B, Add one truck');
    // Same values as separate runs with the same plan.
    expect(result.a).toEqual(summarise(runReplications(urban.scenarios.a, urban.plan)));
  });

  it('screw supplier: the dock is better than the van', () => {
    const result = compareScenarios(screws.scenarios, screws.plan);
    expect(result.bMinusA.totalTime!.verdict).toBe('worse');
    expect(scenarioTexts(screws.config, result).headline).toBe(
      'Better option: A, Add a second dock',
    );
  });

  it('identical scenarios show no difference', () => {
    const { reference } = urban.scenarios;
    const result = compareScenarios({ reference, a: reference, b: reference }, urban.plan);
    const { headline, details } = scenarioTexts(urban.config, result);
    expect(headline).toBe('No clear difference between A and B');
    expect(details[0]).toContain('no clear difference');
    expect(formatChange('totalTime', result.bMinusA.totalTime)).toBe('≈ no change');
  });

  it('describes what each scenario changes', () => {
    expect(overridesText(urban.config, 'a')).toBe('Average demand: 12 orders per hour. Loading docks: 4 docks');
    expect(overridesText(screws.config, 'reference')).toBe('Base values');
  });
});

describe('diagnosis', () => {
  const texts = (c: typeof urban, params: typeof urban.base, result: Diagnosis) => {
    const { headline, conclusion } = diagnosisTexts(c.config, params, c.thresholds, result);
    return { headline, conclusion: conclusion.join(' ') };
  };

  it('urban delivery, base: nothing limits the flow, and it says so', () => {
    const result = diagnose(urban.base, urban.plan, urban.thresholds);
    expect(result.bottleneck.limiting).toBeNull();
    expect(result.confirmed).toBeNull();
    const { headline, conclusion } = texts(urban, urban.base, result);
    expect(headline).toBe('No resource limits the flow with these settings');
    expect(conclusion).not.toContain('confirm');
  });

  it('urban delivery with more demand: trucks, confirmed by the tests', () => {
    const { reference } = urban.scenarios;
    const result = diagnose(reference, urban.plan, urban.thresholds);
    expect(result.bottleneck.limiting).toBe('trucks');
    expect(result.confirmed).toBe(true);
    const { headline, conclusion } = texts(urban, reference, result);
    expect(headline).toBe('Trucks limit the flow');
    expect(conclusion).toContain('The tests confirm it: +1 truck');

    // The text follows the results: change them and it says something else.
    const doubtful = texts(urban, reference, { ...result, confirmed: false }).conclusion;
    expect(doubtful).toContain('The tests do not confirm it');
    const useless = texts(urban, reference, { ...result, best: null, similarToBest: [] }).conclusion;
    expect(useless).toContain('None of the three tests clearly reduces');
  });

  it('screw supplier: docks, confirmed by the tests', () => {
    const result = diagnose(screws.base, screws.plan, screws.thresholds);
    expect(result.bottleneck.limiting).toBe('docks');
    expect(result.confirmed).toBe(true);
    expect(texts(screws, screws.base, result).headline).toBe('Docks limit the flow');
  });

  it('tests each improvement from the current settings, with the same method', () => {
    const result = diagnose(urban.base, urban.plan, urban.thresholds);
    const current = runReplications(urban.base, urban.plan);
    const faster = runReplications({ ...urban.base, loading: { mean: 36, cv: 0.3 } }, urban.plan);
    expect(result.current).toEqual(summarise(current));
    expect(result.tests.loading.change).toEqual(compare(current, faster));
  });

  it('survives extreme settings', () => {
    for (const change of [{ ratePerHour: 0.05 }, { ratePerHour: 60, docks: 1, trucks: 1 }]) {
      const params = { ...urban.base, ...change };
      const result = diagnose(params, urban.plan, urban.thresholds);
      const all = JSON.stringify(texts(urban, params, result));
      expect(all).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});
