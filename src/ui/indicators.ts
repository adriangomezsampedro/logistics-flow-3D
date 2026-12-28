import { detectBottleneck, type Resource } from '../analysis/bottleneck.ts';
import { toThresholds } from '../config/params.ts';
import type { CompanyConfig } from '../config/types.ts';
import type { Metrics } from '../sim/metrics.ts';
import { createBar, h, setText } from './dom.ts';
import {
  bottleneckText,
  capitalise,
  formatMinutes,
  formatPercent,
  formatWindow,
  NO_DATA,
  resourceTerm,
} from './texts.ts';

interface Tile {
  label: string;
  help: string;
  value: (m: Metrics) => string;
}

/** The four indicators: recent period large, whole run below. */
export function createIndicators(config: CompanyConfig) {
  const { unit, vehicle } = config.terms;
  const deadline = formatWindow(config.deadline.value);
  const tiles: Tile[] = [
    {
      label: `Total time per ${unit.singular}`,
      help: 'From arrival to delivery',
      value: (m) => formatMinutes(m.totalTime),
    },
    {
      label: 'Dock wait',
      help: `From ${vehicle.singular} ready with a load to dock occupied`,
      value: (m) => formatMinutes(m.dockWait, 1),
    },
    {
      label: `${capitalise(vehicle.singular)} use`,
      help: 'Time loading or on route / available time',
      value: (m) => formatPercent(m.truckUse),
    },
    {
      label: 'On-time deliveries',
      help: `Delivered in less than ${deadline} / delivered`,
      value: (m) => formatPercent(m.onTimeShare, 1),
    },
  ];
  const recentLabel = `Last ${formatWindow(config.bottleneck.liveWindow.value)}`;

  const views = tiles.map((tile) => {
    const value = h('p', { className: 'figure' });
    const run = h('p', { className: 'run-value' });
    const element = h(
      'div',
      { className: 'card tile' },
      h('h2', { textContent: capitalise(tile.label) }),
      h('small', { textContent: recentLabel }),
      value,
      run,
      h('small', { textContent: tile.help }),
    );
    return { tile, value, run, element };
  });
  const pending = h('p', { className: 'pending' });
  views.at(-1)!.run.after(pending);

  return {
    element: h(
      'section',
      { className: 'tiles', attrs: { 'aria-label': 'Indicators' } },
      ...views.map((view) => view.element),
    ),
    update(recent: Metrics | null, whole: Metrics | null) {
      for (const { tile, value, run } of views) {
        setText(value, recent ? tile.value(recent) : NO_DATA);
        setText(run, `Whole run: ${whole ? tile.value(whole) : NO_DATA}`);
      }
      if (!recent) return setText(pending, '');
      const total = recent.pendingWithinDeadline + recent.pendingOverdue;
      const overdue = recent.pendingOverdue;
      setText(pending, `${total} pending now, ${overdue > 0 ? '⚠ ' : ''}${overdue} overdue`);
    },
  };
}

/** Compares docks and vehicles, and marks the one that limits the flow. */
export function createBottleneckPanel(config: CompanyConfig) {
  const thresholds = toThresholds(config);
  const window = config.bottleneck.liveWindow.value;

  const createResource = (resource: Resource) => {
    const badge = h('span', { className: 'badge' });
    const meter = (label: string, threshold: number) => {
      const value = h('span', { className: 'meter-value' });
      const bar = createBar('', threshold);
      const element = h(
        'div',
        { className: 'meter' },
        h('span', { textContent: label }),
        value,
        bar.element,
      );
      return {
        element,
        set(share: number) {
          setText(value, formatPercent(share));
          bar.set(share);
        },
      };
    };
    const use = meter('In use', thresholds.occupancy);
    const queue = meter(
      resource === 'docks'
        ? `Time with a ${config.terms.vehicle.singular} waiting for a dock`
        : `Time with a load waiting for a ${config.terms.vehicle.singular}`,
      thresholds.queueShare,
    );
    const element = h(
      'div',
      { className: 'resource' },
      h(
        'div',
        { className: 'resource-head' },
        h('h3', { textContent: capitalise(resourceTerm(config, resource).plural) }),
        badge,
      ),
      use.element,
      queue.element,
    );
    return {
      element,
      set(load: { occupancy: number; queueShare: number }, limits: boolean) {
        use.set(load.occupancy);
        queue.set(load.queueShare);
        element.classList.toggle('limiting', limits);
        setText(badge, limits ? '⚠ Limits the flow' : '✓ Not limiting');
      },
    };
  };

  const docks = createResource('docks');
  const trucks = createResource('trucks');
  const summary = h('p', { className: 'summary' });

  return {
    element: h(
      'section',
      { className: 'card bottleneck' },
      h('h2', { textContent: `Bottleneck, last ${formatWindow(window)}` }),
      summary,
      docks.element,
      trucks.element,
      h('small', {
        textContent: `The marks show the thresholds: a resource limits the flow when it is in use at least ${formatPercent(thresholds.occupancy)} of the time and has a queue at least ${formatPercent(thresholds.queueShare)} of the time. A short peak can also trigger it.`,
      }),
    ),
    /** Returns the resource that limits the flow, or null. */
    update(recent: Metrics | null): Resource | null {
      if (!recent) {
        setText(summary, 'Press Play to start.');
        return null;
      }
      const result = detectBottleneck(recent, thresholds);
      setText(summary, bottleneckText(config, result, window));
      docks.set(result.docks, result.limiting === 'docks');
      trucks.set(result.trucks, result.limiting === 'trucks');
      return result.limiting;
    },
  };
}
