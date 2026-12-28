import type { RunPlan } from '../analysis/replications.ts';
import { measure, type Metrics } from '../sim/metrics.ts';
import { deriveSeed } from '../sim/random.ts';
import { Simulation } from '../sim/simulation.ts';
import type { SimParams } from '../sim/types.ts';

/** Simulated minutes per real second. */
export const SPEEDS = [10, 30, 60, 240] as const;

/**
 * Plays one run of the simulation: the first replication of the company's run plan.
 * It starts when the warm-up is over and stops at the end of the horizon.
 */
export class Playback {
  speed: number = SPEEDS[1];
  playing = false;
  sim: Simulation;
  readonly start: number;
  readonly end: number;
  private params: SimParams;
  private readonly seed: number;

  constructor(params: SimParams, plan: RunPlan) {
    this.params = params;
    this.seed = deriveSeed(plan.seed, 0);
    this.start = plan.warmup;
    this.end = plan.warmup + plan.horizon;
    this.sim = this.runTo(this.start);
  }

  get now(): number {
    return this.sim.now;
  }

  get finished(): boolean {
    return this.now >= this.end;
  }

  get progress(): number {
    return (this.now - this.start) / (this.end - this.start);
  }

  tick(realSeconds: number): void {
    if (!this.playing) return;
    this.sim.advanceTo(Math.min(this.end, this.now + realSeconds * this.speed));
    if (this.finished) this.playing = false;
  }

  /**
   * Recalculates the run from its beginning with the same seed and returns to the
   * same moment. What is shown depends only on the settings, not on when they changed.
   */
  setParams(params: SimParams): void {
    this.params = params;
    this.sim = this.runTo(this.now);
  }

  restart(): void {
    this.sim = this.runTo(this.start);
  }

  skipToEnd(): void {
    this.sim.advanceTo(this.end);
    this.playing = false;
  }

  /** Indicators of the last `length` minutes, or null if no time has passed. */
  recent(length: number): Metrics | null {
    return this.window(Math.max(0, this.now - length));
  }

  /** Indicators since the end of the warm-up, or null at that very moment. */
  wholeRun(): Metrics | null {
    return this.window(this.start);
  }

  private window(from: number): Metrics | null {
    return from < this.now ? measure(this.sim, from, this.now) : null;
  }

  private runTo(time: number): Simulation {
    const sim = new Simulation(this.params, this.seed);
    sim.advanceTo(time);
    return sim;
  }
}
