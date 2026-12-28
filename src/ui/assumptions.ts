import type { CompanyConfig } from '../config/types.ts';
import { h } from './dom.ts';
import { assumptionRows, capitalise, modelNotes } from './texts.ts';

export function createAssumptions(config: CompanyConfig, warnings: string[]): HTMLElement {
  const rows = assumptionRows(config);
  return h(
    'details',
    { className: 'card assumptions', id: 'assumptions' },
    h('summary', {}, h('h2', { textContent: 'Assumptions' })),
    h('p', {
      textContent:
        'Values come from the company file. Assumed: proposed without company data. Estimated: given by someone who knows the operation. Measured: calculated from records.',
    }),
    warnings.length > 0
      ? h('ul', { className: 'notice' }, ...warnings.map((text) => h('li', { textContent: `⚠ ${text}` })))
      : null,
    h(
      'table',
      {},
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          ...['Input', 'Value', 'Source', 'Note'].map((text) =>
            h('th', { textContent: text, scope: 'col' }),
          ),
        ),
      ),
      h(
        'tbody',
        {},
        ...rows.map((row) =>
          h(
            'tr',
            {},
            h('th', { textContent: row.label, scope: 'row' }),
            h('td', { textContent: row.value }),
            h('td', { textContent: capitalise(row.source) }),
            h('td', { textContent: row.note }),
          ),
        ),
      ),
    ),
    h('h3', { textContent: 'How the model works' }),
    h('ul', {}, ...modelNotes(config).map((text) => h('li', { textContent: text }))),
  );
}
