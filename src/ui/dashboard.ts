import type { Resource } from '../analysis/bottleneck.ts';
import { toRunPlan, toSimParams } from '../config/params.ts';
import type { CompanyConfig } from '../config/types.ts';
import { createDiagnosisPanel, createScenarioPanel } from './analysisPanels.ts';
import { createAssumptions } from './assumptions.ts';
import { createControls, createPlaybackBar } from './controls.ts';
import { h, setText } from './dom.ts';
import { createFlow } from './flow.ts';
import { createBottleneckPanel, createIndicators } from './indicators.ts';
import { Playback } from './playback.ts';
import { createScenePanel } from './scenePanel.ts';
import { capacityText, clockLabel, releaseText } from './texts.ts';

/** While playing, texts and bars change at most this often, in ms. Only the 3D view moves in every frame. */
const TEXT_INTERVAL = 100;
/** The same for the indicators, which need more calculation. */
const INDICATOR_INTERVAL = 200;
/** Longest real time per frame, in s, so that a hidden tab does not jump ahead. */
const MAX_FRAME = 0.1;

export interface Dashboard {
  element: HTMLElement;
  /** Stops the animation. Call it before replacing the dashboard. */
  destroy(): void;
}

export function createDashboard(config: CompanyConfig, warnings: string[]): Dashboard {
  let params = toSimParams(config);
  const playback = new Playback(params, toRunPlan(config));
  playback.playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  const scene = createScenePanel(config);
  const flow = createFlow(config);
  const indicators = createIndicators(config);
  const bottleneck = createBottleneckPanel(config);
  const diagnosis = createDiagnosisPanel(config, params);
  const scenarios = createScenarioPanel(config);
  const capacity = h('p', { className: 'notice', attrs: { role: 'status' } });

  let limiting: Resource | null = null;
  let stale = true;
  let lastMeasured = 0;
  let lastRendered = 0;
  /** Shows a change at once, without waiting for the next frame. */
  const refresh = () => {
    stale = true;
    render(performance.now());
  };
  const bar = createPlaybackBar(playback, refresh);
  const controls = createControls(config, params, (changed) => {
    params = changed;
    playback.setParams(params);
    diagnosis.update(params);
    refresh();
  });

  const render = (time: number) => {
    if (!stale && time - lastRendered < TEXT_INTERVAL) return;
    lastRendered = time;
    bar.update(clockLabel(config, playback.now));
    flow.update(playback.sim);
    if (!stale && time - lastMeasured < INDICATOR_INTERVAL) return;
    stale = false;
    lastMeasured = time;
    const recent = playback.recent(config.bottleneck.liveWindow.value);
    indicators.update(recent, playback.wholeRun());
    limiting = bottleneck.update(recent);
    const warning = capacityText(config, params);
    capacity.hidden = warning === null;
    setText(capacity, warning === null ? '' : `⚠ ${warning}`);
  };

  let frame = 0;
  let previous = performance.now();
  const loop = (time: number) => {
    const wasPlaying = playback.playing;
    const elapsed = Math.max(0, time - previous) / 1000;
    playback.tick(Math.min(MAX_FRAME, elapsed));
    previous = time;
    if (wasPlaying && !playback.playing) stale = true;
    if (wasPlaying || stale) render(time);
    scene.frame({ sim: playback.sim, limiting, speed: playback.speed, elapsed: Math.min(MAX_FRAME, elapsed) });
    frame = requestAnimationFrame(loop);
  };
  render(previous);
  frame = requestAnimationFrame(loop);

  return {
    element: h(
      'main',
      {},
      h(
        'div',
        { className: 'intro' },
        h('h1', { textContent: config.company.question }),
        h('p', { textContent: `${config.company.description}. ${releaseText(config)}` }),
      ),
      bar.element,
      capacity,
      scene.element,
      indicators.element,
      h('div', { className: 'columns' }, controls, bottleneck.element),
      flow.element,
      diagnosis.element,
      scenarios.element,
      createAssumptions(config, warnings),
    ),
    destroy() {
      cancelAnimationFrame(frame);
      scene.destroy();
      diagnosis.destroy();
      scenarios.destroy();
    },
  };
}
