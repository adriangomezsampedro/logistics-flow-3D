import { companies, type CompanyEntry } from './companies.ts';
import { createDashboard, type Dashboard } from './dashboard.ts';
import { h } from './dom.ts';

const app = document.querySelector<HTMLElement>('#app')!;
const content = h('div');
let dashboard: Dashboard | null = null;

function show({ id, result }: CompanyEntry): void {
  dashboard?.destroy();
  dashboard = null;
  if (result.ok) {
    dashboard = createDashboard(result.config, result.warnings);
    content.replaceChildren(dashboard.element);
    return;
  }
  content.replaceChildren(
    h(
      'main',
      {},
      h('h1', { textContent: `configs/${id}.json has errors` }),
      h('ul', { className: 'notice' }, ...result.errors.map((text) => h('li', { textContent: text }))),
    ),
  );
}

const selector = h(
  'select',
  {},
  ...companies.map(({ id, label }) => h('option', { value: id, textContent: label })),
);
selector.addEventListener('change', () => {
  show(companies.find(({ id }) => id === selector.value)!);
});

const assumptionsLink = h('button', { type: 'button', textContent: 'Assumptions' });
assumptionsLink.addEventListener('click', () => {
  const panel = document.querySelector<HTMLDetailsElement>('#assumptions');
  if (!panel) return;
  panel.open = true;
  panel.scrollIntoView();
  panel.querySelector('summary')!.focus({ preventScroll: true });
});

app.append(
  h(
    'header',
    {},
    h('span', { className: 'simulated', textContent: '⚠ Simulated data' }),
    h('label', {}, 'Company', selector),
    assumptionsLink,
  ),
  content,
);
if (companies[0]) show(companies[0]);
else content.append(h('p', { textContent: 'There are no company files in configs/.' }));
