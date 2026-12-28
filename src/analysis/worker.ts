/** Runs the replications outside the page, so that the view does not freeze. */
import type { SimParams } from '../sim/types.ts';
import type { Thresholds } from './bottleneck.ts';
import { compareScenarios, type ScenarioComparison } from './comparison.ts';
import { diagnose, type Diagnosis } from './diagnosis.ts';
import type { RunPlan } from './replications.ts';

export type AnalysisRequest =
  | { kind: 'scenarios'; params: { reference: SimParams; a: SimParams; b: SimParams }; plan: RunPlan }
  | { kind: 'diagnosis'; params: SimParams; plan: RunPlan; thresholds: Thresholds };

export type AnalysisResponse = ScenarioComparison | Diagnosis;

addEventListener('message', ({ data }: MessageEvent<AnalysisRequest>) => {
  postMessage(
    data.kind === 'scenarios'
      ? compareScenarios(data.params, data.plan)
      : diagnose(data.params, data.plan, data.thresholds),
  );
});
