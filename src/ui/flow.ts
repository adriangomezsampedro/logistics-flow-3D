import type { CompanyConfig } from '../config/types.ts';
import type { Simulation } from '../sim/simulation.ts';
import type { Trip } from '../sim/types.ts';
import { createBar, h, setText } from './dom.ts';
import { capitalise, count } from './texts.ts';

const MAX_DOTS = 60;

const loadingProgress = (trip: Trip, now: number) =>
  (now - trip.loadingStartedAt!) / trip.loadingTime;
const routeProgress = (trip: Trip, now: number) => (now - trip.departedAt!) / trip.routeTime;

function createRow(label: string) {
  const status = h('span', { className: 'row-status' });
  const bar = createBar('thin');
  const element = h('li', {}, h('strong', { textContent: label }), status, bar.element);
  return {
    element,
    set(state: string, text: string, progress: number) {
      if (element.dataset.state !== state) element.dataset.state = state;
      setText(status, text);
      bar.set(progress);
    },
  };
}

/** Current state of the warehouse, docks and fleet. Only reads the simulation. */
export function createFlow(config: CompanyConfig) {
  const { unit, vehicle } = config.terms;
  const vehicleName = (id: number) => `${capitalise(vehicle.singular)} ${id + 1}`;

  const waiting = h('p', { className: 'figure' });
  const dots = h('div', { className: 'dots', attrs: { 'aria-hidden': 'true' } });
  const more = h('small');
  const nextLoad = h('p', { className: 'note' });
  const dockList = h('ul', { className: 'rows' });
  const dockQueue = h('p', { className: 'note' });
  const fleet = h('ul', { className: 'rows' });
  let dockRows: ReturnType<typeof createRow>[] = [];
  let truckRows: ReturnType<typeof createRow>[] = [];

  const resize = (sim: Simulation) => {
    if (dockRows.length !== sim.docks.length) {
      dockRows = sim.docks.map((_, i) => createRow(`Dock ${i + 1}`));
      dockList.replaceChildren(...dockRows.map((row) => row.element));
    }
    if (truckRows.length !== sim.trucks.length) {
      truckRows = sim.trucks.map((truck) => createRow(vehicleName(truck.id)));
      fleet.replaceChildren(...truckRows.map((row) => row.element));
    }
  };

  const element = h(
    'section',
    { className: 'flow', attrs: { 'aria-label': 'Current state' } },
    h('div', { className: 'card' }, h('h2', { textContent: 'Warehouse' }), waiting, dots, more, nextLoad),
    h('div', { className: 'card' }, h('h2', { textContent: 'Docks' }), dockList, dockQueue),
    h(
      'div',
      { className: 'card' },
      h('h2', { textContent: capitalise(vehicle.plural) }),
      fleet,
    ),
  );

  return {
    element,
    update(sim: Simulation) {
      resize(sim);
      const { now } = sim;
      const stock = sim.warehouse.length;
      const { capacity } = sim.params;

      setText(waiting, `${count(stock, unit)} waiting`);
      const shown = Math.min(stock, MAX_DOTS);
      while (dots.childElementCount > shown) dots.lastElementChild!.remove();
      while (dots.childElementCount < shown) dots.append(h('i'));
      setText(more, stock > shown ? `+${stock - shown} more` : '');
      const lastPeriod = sim.truckQueuePeriods.at(-1);
      const blocked = lastPeriod !== undefined && lastPeriod.to === null;
      setText(
        nextLoad,
        blocked
          ? `⚠ A load is ready, but no ${vehicle.singular} is free`
          : `Next load: ${Math.min(stock, capacity)} of ${capacity}`,
      );

      sim.docks.forEach((tripId, i) => {
        const row = dockRows[i]!;
        if (tripId === null) return row.set('idle', 'Free', 0);
        const trip = sim.trips[tripId]!;
        row.set('loading', `Loading ${vehicleName(trip.truckId).toLowerCase()}`, loadingProgress(trip, now));
      });
      const queue = sim.dockQueue.length;
      setText(
        dockQueue,
        queue > 0
          ? `⚠ ${count(queue, vehicle)} waiting for a dock`
          : `No ${vehicle.plural} waiting for a dock`,
      );

      sim.trucks.forEach((truck, i) => {
        const row = truckRows[i]!;
        if (truck.tripId === null) return row.set('idle', 'Available', 0);
        const trip = sim.trips[truck.tripId]!;
        const load = trip.unitIds.length;
        if (truck.status === 'waiting_for_dock') return row.set('waiting', 'Waiting for a dock', 0);
        if (truck.status === 'loading') {
          return row.set('loading', `Loading ${count(load, unit)}`, loadingProgress(trip, now));
        }
        const delivered = trip.unitIds.filter((id) => sim.units[id]!.deliveredAt !== null).length;
        const text = delivered === load ? 'Returning' : `On route, ${delivered} of ${load} delivered`;
        row.set('on_route', text, routeProgress(trip, now));
      });
    },
  };
}
