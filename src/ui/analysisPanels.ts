import {
  INDICATORS,
  type Changes,
  type Estimates,
  type ScenarioComparison,
} from '../analysis/comparison.ts';
import { TEST_IDS, type Diagnosis } from '../analysis/diagnosis.ts';
import type { AnalysisRequest, AnalysisResponse } from '../analysis/worker.ts';
import { applyScenario, toRunPlan, toSimParams, toThresholds } from '../config/params.ts';
import type { CompanyConfig } from '../config/types.ts';
import type { SimParams } from '../sim/types.ts';
import {
  diagnosisTexts,
  formatChange,
  formatEstimate,
  indicatorLabel,
  planText,
  scenarioTexts,
  settingsText,
  testLabel,
} from './analysisTexts.ts';
import { h, setText } from './dom.ts';
import { capacityText, overridesText } from './texts.ts';

/** Wait after the last change of a control before calculating, in ms. */
const SETTLE_TIME = 400;

/** Runs one analysis at a time. A new request replaces the one in progress. */
class AnalysisJob {
  private worker: Worker | null = null;

  run<T extends AnalysisResponse>(
    request: AnalysisRequest,
    onDone: (result: T) => void,
    onError: () => void,
  ): void {
    this.cancel();
    const worker = new Worker(new URL('../analysis/worker.ts', import.meta.url), { type: 'module' });
    this.worker = worker;
    worker.addEventListener('message', ({ data }: MessageEvent<T>) => {
      this.cancel();
      onDone(data);
    });
    worker.addEventListener('error', () => {
      this.cancel();
      onError();
    });
    worker.postMessage(request);
  }

  cancel(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

interface Column {
  name: string;
  detail?: string;
  estimates?: Estimates;
  changes?: Changes;
}

/** One row per indicator. Each column shows a value, a change, or both. */
function createTable(config: CompanyConfig, caption: string, columns: Column[]): HTMLElement {
  return h(
    'table',
    { className: 'comparison' },
    h('caption', { textContent: caption }),
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', { textContent: 'Indicator', scope: 'col' }),
        ...columns.map(({ name, detail }) =>
          h('th', { scope: 'col' }, name, detail ? h('small', { textContent: detail }) : null),
        ),
      ),
    ),
    h(
      'tbody',
      {},
      ...INDICATORS.map(({ key }) =>
        h(
          'tr',
          {},
          h('th', { textContent: indicatorLabel(config, key), scope: 'row' }),
          ...columns.map(({ name, estimates, changes }) =>
            h(
              'td',
              { attrs: { 'data-label': name } },
              estimates ? h('span', { textContent: formatEstimate(key, estimates[key]) }) : null,
              changes
                ? h('span', {
                    className: 'change',
                    textContent: formatChange(key, changes[key]),
                    attrs: { 'data-verdict': changes[key]?.verdict ?? 'unclear' },
                  })
                : null,
            ),
          ),
        ),
      ),
    ),
  );
}

const LEGEND = '✓ better, ✕ worse, ≈ no clear difference: the 95% interval includes zero.';
const FAILED = 'The calculation failed. Reload the page to try again.';

const paragraphs = (texts: string[]) => texts.map((textContent) => h('p', { textContent }));

export interface AnalysisPanel {
  element: HTMLElement;
  destroy(): void;
}

/** Scenarios A and B of the company file, compared with its reference scenario. */
export function createScenarioPanel(config: CompanyConfig): AnalysisPanel {
  const job = new AnalysisJob();
  const plan = toRunPlan(config);
  const { reference, a, b } = config.scenarios;
  const params = {
    reference: toSimParams(applyScenario(config, 'reference')),
    a: toSimParams(applyScenario(config, 'a')),
    b: toSimParams(applyScenario(config, 'b')),
  };
  const body = h('div', { className: 'analysis' }, h('p', { textContent: 'Calculating…' }));

  const show = (result: ScenarioComparison) => {
    const { headline, details } = scenarioTexts(config, result);
    const warnings = (['reference', 'a', 'b'] as const).flatMap((key) => {
      const text = capacityText(config, params[key]);
      return text ? [`⚠ ${config.scenarios[key].name}: ${text}`] : [];
    });
    body.replaceChildren(
      h('p', { className: 'headline', textContent: headline }),
      ...paragraphs(details),
      ...warnings.map((textContent) => h('p', { className: 'notice', textContent })),
      createTable(config, `Changes in A and B are measured from “${reference.name}”.`, [
        { name: reference.name, detail: overridesText(config, 'reference'), estimates: result.reference },
        { name: `A: ${a.name}`, detail: overridesText(config, 'a'), estimates: result.a, changes: result.aChange },
        { name: `B: ${b.name}`, detail: overridesText(config, 'b'), estimates: result.b, changes: result.bChange },
        { name: 'B − A', changes: result.bMinusA },
      ]),
      h('small', { textContent: `${LEGEND} ${planText(plan)}` }),
    );
  };
  job.run<ScenarioComparison>({ kind: 'scenarios', params, plan }, show, () =>
    body.replaceChildren(h('p', { textContent: FAILED })),
  );

  return {
    element: h(
      'section',
      { className: 'card' },
      h('h2', { textContent: `Scenarios: ${config.company.question}` }),
      h('small', {
        textContent: 'Fixed in the company file. They do not change with the controls above.',
      }),
      body,
    ),
    destroy: () => job.cancel(),
  };
}

export interface DiagnosisPanel extends AnalysisPanel {
  /** Calculates the diagnosis of new settings, once they stop changing. */
  update(params: SimParams): void;
}

export function createDiagnosisPanel(config: CompanyConfig, initial: SimParams): DiagnosisPanel {
  const job = new AnalysisJob();
  const plan = toRunPlan(config);
  const thresholds = toThresholds(config);
  const settings = h('p', { className: 'note' });
  const status = h('p', { attrs: { role: 'status' } });
  const body = h('div', { className: 'analysis' });
  let timer = 0;

  const show = (params: SimParams, result: Diagnosis) => {
    const { limiting } = result.bottleneck;
    const { headline, evidence, conclusion } = diagnosisTexts(config, params, thresholds, result);
    const warning = capacityText(config, params);
    setText(status, '');
    body.classList.remove('outdated');
    body.replaceChildren(
      h('p', {
        className: limiting ? 'headline limited' : 'headline',
        textContent: `${limiting ? '⚠' : '✓'} ${headline}`,
      }),
      warning ? h('p', { className: 'notice', textContent: `⚠ ${warning}` }) : '',
      h('h3', { textContent: 'How it was detected' }),
      h('ul', {}, ...evidence.map((textContent) => h('li', { textContent }))),
      h('h3', { textContent: 'What would improve it' }),
      h('ul', {}, ...conclusion.map((textContent) => h('li', { textContent }))),
      createTable(config, 'Each improvement is tested on its own.', [
        { name: 'Current settings', estimates: result.current },
        ...TEST_IDS.map((id) => ({ name: testLabel(config, id), ...pick(result.tests[id]) })),
      ]),
      h('small', { textContent: `${LEGEND} ${planText(plan)}` }),
    );
  };
  const pick = ({ estimates, change }: Diagnosis['tests']['dock']) => ({ estimates, changes: change });

  const calculate = (params: SimParams) =>
    job.run<Diagnosis>(
      { kind: 'diagnosis', params, plan, thresholds },
      (result) => show(params, result),
      () => setText(status, FAILED),
    );

  const update = (params: SimParams, delay = SETTLE_TIME) => {
    clearTimeout(timer);
    job.cancel();
    setText(settings, `Current settings: ${settingsText(config, params)}.`);
    setText(status, 'Calculating…');
    // The previous result stays in place, dimmed, so that the page does not jump.
    body.classList.add('outdated');
    timer = window.setTimeout(() => calculate(params), delay);
  };
  update(initial, 0);

  return {
    element: h(
      'section',
      { className: 'card' },
      h('h2', { textContent: 'Diagnosis' }),
      settings,
      status,
      body,
    ),
    update: (params) => update(params),
    destroy() {
      clearTimeout(timer);
      job.cancel();
    },
  };
}
