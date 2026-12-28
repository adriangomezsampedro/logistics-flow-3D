/**
 * Where everything stands. Pure geometry: the ground is the x-z plane, the
 * warehouse front is z = 0 and the yard is on the positive side.
 */
import type { Simulation } from '../sim/simulation.ts';

export interface Pose {
  x: number;
  z: number;
  /** Direction of travel: 0 faces +z, a quarter turn faces +x. */
  heading: number;
}

export interface LayoutInput {
  docks: number;
  trucks: number;
  capacity: number;
}

export interface Layout {
  warehouse: { x: number; width: number; depth: number };
  docks: Pose[];
  /** One waiting place per truck that could ever wait for a dock. */
  queue: Pose[];
  /** One parking place per truck. */
  parking: Pose[];
  /** Closed ring road around the depot; `share` goes from 0 to 1, starting at the gate. */
  road(share: number): Pose;
  destinations: Pose[];
  halfWidth: number;
  front: number;
  back: number;
}

const DOCK_SPACING = 4;
const TRUCK_SPACING = 3;
const ROW_SPACING = 5;
const PARKING_ROWS = 3;
const WAREHOUSE_DEPTH = 8;
const GAP = 3;
const QUEUE_START = 9.5;
const ROAD_RADIUS = 5;
const ROAD_MARGIN = 4;
const MAX_DESTINATIONS = 20;
/** Share of the route drawn between the dock and the gate, and again at the end. */
const YARD_SHARE = 0.04;

export function createLayout({ docks, trucks, capacity }: LayoutInput): Layout {
  const warehouseWidth = Math.max(docks * DOCK_SPACING + 2, 12);
  const centred = (i: number, n: number, spacing: number) => (i - (n - 1) / 2) * spacing;

  // Warehouse on the left, parking on its right, waiting trucks in front.
  const parkingColumns = Math.ceil(trucks / PARKING_ROWS);
  const parkingWidth = parkingColumns * TRUCK_SPACING;
  const siteWidth = warehouseWidth + GAP + parkingWidth;
  const warehouseX = (warehouseWidth - siteWidth) / 2;
  const parkingX = (siteWidth - parkingWidth) / 2;
  const parking = Array.from({ length: trucks }, (_, i) => ({
    x: parkingX + centred(i % parkingColumns, parkingColumns, TRUCK_SPACING),
    z: -WAREHOUSE_DEPTH + 3 + Math.floor(i / parkingColumns) * ROW_SPACING,
    heading: 0,
  }));

  const waiting = Math.max(0, trucks - docks);
  const perRow = Math.floor(siteWidth / TRUCK_SPACING);
  const queueRows = Math.max(1, Math.ceil(waiting / perRow));
  const queue = Array.from({ length: waiting }, (_, i) => ({
    x: -siteWidth / 2 + (i % perRow) * TRUCK_SPACING + TRUCK_SPACING / 2,
    z: QUEUE_START + Math.floor(i / perRow) * ROW_SPACING,
    heading: 0,
  }));

  const halfWidth = siteWidth / 2 + ROAD_MARGIN;
  const front = QUEUE_START + (queueRows - 1) * ROW_SPACING + ROAD_MARGIN + 1;
  const back = -WAREHOUSE_DEPTH - ROAD_MARGIN;
  const road = createRoad(halfWidth, front, back);

  // A full load is delivered exactly when the truck passes each destination.
  const shown = Math.min(capacity, MAX_DESTINATIONS);
  const destinations = Array.from({ length: shown }, (_, i) => {
    const pose = road(roadShare((i + 1) / (shown + 1)));
    const distance = 3.2;
    return {
      x: pose.x - Math.cos(pose.heading) * distance,
      z: pose.z + Math.sin(pose.heading) * distance,
      heading: pose.heading,
    };
  });

  return {
    warehouse: { x: warehouseX, width: warehouseWidth, depth: WAREHOUSE_DEPTH },
    docks: Array.from({ length: docks }, (_, i) => ({
      x: warehouseX + centred(i, docks, DOCK_SPACING),
      z: 2.3,
      heading: 0,
    })),
    queue,
    parking,
    road,
    destinations,
    halfWidth,
    front,
    back,
  };
}

/** Rounded rectangle, made of straight parts and quarter turns. */
function createRoad(halfWidth: number, front: number, back: number): Layout['road'] {
  const r = ROAD_RADIUS;
  const quarter = (Math.PI / 2) * r;
  const half = halfWidth - r;
  const side = front - back - 2 * r;
  const parts = [
    { length: half, turn: 0 },
    { length: quarter, turn: Math.PI / 2 },
    { length: side, turn: 0 },
    { length: quarter, turn: Math.PI / 2 },
    { length: 2 * half, turn: 0 },
    { length: quarter, turn: Math.PI / 2 },
    { length: side, turn: 0 },
    { length: quarter, turn: Math.PI / 2 },
    { length: half, turn: 0 },
  ];
  const total = parts.reduce((sum, part) => sum + part.length, 0);

  return (share) => {
    let left = Math.min(1, Math.max(0, share)) * total;
    let x = 0;
    let z = front;
    let heading = Math.PI / 2;
    for (const { length, turn } of parts) {
      const distance = Math.min(left, length);
      if (turn === 0) {
        x += Math.sin(heading) * distance;
        z += Math.cos(heading) * distance;
      } else {
        const end = heading + distance / r;
        x += r * (Math.cos(heading) - Math.cos(end));
        z += r * (Math.sin(end) - Math.sin(heading));
        heading = end;
      }
      left -= distance;
      if (left <= 0) break;
    }
    return { x, z, heading };
  };
}

const roadShare = (progress: number) => (progress - YARD_SHARE) / (1 - 2 * YARD_SHARE);

const between = (a: Pose, b: Pose, t: number): Pose => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
  heading: a.heading + (b.heading - a.heading) * t,
});

export interface TruckView {
  pose: Pose;
  /** Load on board as a share of the capacity. */
  load: number;
}

/** Place and load of one truck, read from the simulation. */
export function truckView(layout: Layout, sim: Simulation, truckId: number): TruckView {
  const truck = sim.trucks[truckId]!;
  const home = layout.parking[truckId]!;
  if (truck.tripId === null) return { pose: home, load: 0 };

  const trip = sim.trips[truck.tripId]!;
  const full = trip.unitIds.length / sim.params.capacity;
  if (truck.status === 'waiting_for_dock') {
    return { pose: layout.queue[sim.dockQueue.indexOf(trip.id)] ?? home, load: 0 };
  }
  const dock = layout.docks[trip.dockId!]!;
  if (truck.status === 'loading') {
    const progress = (sim.now - trip.loadingStartedAt!) / trip.loadingTime;
    return { pose: dock, load: full * Math.min(1, progress) };
  }

  const progress = Math.min(1, (sim.now - trip.departedAt!) / trip.routeTime);
  const pending = trip.unitIds.filter((id) => sim.units[id]!.deliveredAt === null).length;
  const load = pending / sim.params.capacity;
  if (progress < YARD_SHARE) {
    return { pose: between(dock, layout.road(0), progress / YARD_SHARE), load };
  }
  if (progress > 1 - YARD_SHARE) {
    const gate = layout.road(0);
    return { pose: between(gate, home, (progress - 1 + YARD_SHARE) / YARD_SHARE), load };
  }
  return { pose: layout.road(roadShare(progress)), load };
}
