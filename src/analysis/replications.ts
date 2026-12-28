import { measure, type Metrics } from '../sim/metrics.ts';
import { deriveSeed } from '../sim/random.ts';
import { Simulation } from '../sim/simulation.ts';
import type { SimParams } from '../sim/types.ts';

/** Times in minutes. */
export interface RunPlan {
  warmup: number;
  horizon: number;
  replications: number;
  seed: number;
}

/** Replication k uses the same seed for every scenario, so scenarios can be paired. */
export function runReplications(params: SimParams, plan: RunPlan): Metrics[] {
  return Array.from({ length: plan.replications }, (_, k) => {
    const sim = new Simulation(params, deriveSeed(plan.seed, k));
    sim.advanceTo(plan.warmup + plan.horizon);
    return measure(sim, plan.warmup, plan.warmup + plan.horizon);
  });
}
