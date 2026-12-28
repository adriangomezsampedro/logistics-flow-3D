import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Simulation } from '../sim/simulation.ts';
import type { TruckStatus } from '../sim/types.ts';
import { Label } from './label.ts';
import { createLayout, truckView, type Layout, type Pose } from './layout.ts';
import { QualityControl } from './quality.ts';

/** Colours come from the page styles, so 2D and 3D always match. */
export interface Palette {
  page: string;
  surface: string;
  raised: string;
  line: string;
  ink: string;
  inkSoft: string;
  accent: string;
  loading: string;
  warning: string;
  critical: string;
}

/** Texts written with the words of the company. */
export interface SceneTexts {
  dock(id: number): string;
  waiting(units: number): string;
  limiting: { docks: string; trucks: string };
}

export interface FrameInput {
  sim: Simulation;
  limiting: 'docks' | 'trucks' | null;
  /** Simulated minutes per second; movements between places are shorter when it is high. */
  speed: number;
  /** Real seconds since the previous frame. */
  elapsed: number;
}

const MAX_STOCK = 240;
const VIEW_DIRECTION = new THREE.Vector3(0.45, 0.9, 1).normalize();

/** Quality levels, from best to fastest (see quality.ts). */
const QUALITY = [
  { pixelRatio: 2, shadows: true },
  { pixelRatio: 1.5, shadows: false },
  { pixelRatio: 1, shadows: false },
] as const;

type Triple = [number, number, number];
interface FixedBox {
  size: Triple;
  position: Triple;
  turn?: number;
}

interface TruckObject {
  group: THREE.Group;
  cab: THREE.Mesh;
  cargo: THREE.Mesh;
  mark: THREE.Mesh;
}

/** 3D view of the depot. It only reads the simulation and never changes it. */
export class SceneView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 1, 1000);
  private readonly controls: OrbitControls;
  private readonly sun = new THREE.DirectionalLight('#ffffff', 2.2);
  private readonly container: HTMLElement;
  private readonly palette: Palette;
  private readonly texts: SceneTexts;
  private readonly resizeObserver: ResizeObserver;
  private readonly visibilityObserver: IntersectionObserver;

  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  /** Platform and front panel of a truck, in one piece. */
  private readonly chassis = mergeGeometries([
    new THREE.BoxGeometry(1.6, 0.3, 4).translate(0, 0.45, 0),
    new THREE.BoxGeometry(1.6, 1.4, 0.12).translate(0, 1.2, 0.85),
  ]);
  private readonly materials: Record<
    'yard' | 'road' | 'wall' | 'door' | 'destination' | 'chassis' | 'unit' | 'stock' | 'mark' | 'pad' | TruckStatus,
    THREE.MeshLambertMaterial
  >;

  /** Everything that depends on the number of docks and trucks. */
  private site = new THREE.Group();
  private siteKey = '';
  private layout!: Layout;
  private trucks: TruckObject[] = [];
  private pads: THREE.Mesh[] = [];
  private stock!: THREE.InstancedMesh;
  private stockPlaces = 0;
  private stockLabel!: Label;
  private limitLabel!: Label;
  private labels: Label[] = [];
  private disposables: { dispose(): void }[] = [];

  private lastSim: Simulation | null = null;
  private lastTime = -1;
  private lastLimiting: FrameInput['limiting'] = null;
  private dirty = true;
  private moving = false;
  private visible = true;
  private userMovedCamera = false;
  private readonly quality = new QualityControl(QUALITY.length);

  constructor(container: HTMLElement, palette: Palette, texts: SceneTexts) {
    this.container = container;
    this.palette = palette;
    this.texts = texts;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.append(this.renderer.domElement);
    this.scene.background = new THREE.Color(palette.page);

    const material = (color: string) => new THREE.MeshLambertMaterial({ color });
    this.materials = {
      yard: material(palette.raised),
      road: material(palette.line),
      wall: material('#6f7780'),
      door: material(palette.surface),
      destination: material('#59616a'),
      chassis: material('#8b939c'),
      unit: material(palette.ink),
      // Not shared with the load of the trucks: Three.js prepares a material again each
      // time it alternates between single and repeated objects.
      stock: material(palette.ink),
      pad: material(palette.line),
      mark: material(palette.critical),
      idle: material(palette.inkSoft),
      waiting_for_dock: material(palette.warning),
      loading: material(palette.loading),
      on_route: material(palette.accent),
    };

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#30343a', 1.6), this.sun, this.sun.target);
    this.scene.add(this.site);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = 1.2;
    this.controls.addEventListener('change', () => (this.dirty = true));
    this.controls.addEventListener('start', () => (this.userMovedCamera = true));
    // Vertical swipes keep scrolling the page; sideways swipes turn and pinches zoom the view.
    this.renderer.domElement.style.touchAction = 'pan-y';
    // The wheel also scrolls the page, unless Ctrl is pressed (or a trackpad pinches).
    container.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey) event.stopPropagation();
      },
      { capture: true, passive: true },
    );

    this.applyQuality();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.visibilityObserver = new IntersectionObserver(([entry]) => {
      this.visible = entry!.isIntersecting;
      this.dirty = true;
    });
    this.visibilityObserver.observe(container);
  }

  /** Draws a frame, only if something has changed and the view is on screen. */
  frame({ sim, limiting, speed, elapsed }: FrameInput): void {
    const { docks, trucks, capacity } = sim.params;
    const key = `${docks}/${trucks}/${capacity}`;
    if (key !== this.siteKey) {
      this.siteKey = key;
      this.buildSite(sim);
      this.resetView();
    }
    const newRun = sim !== this.lastSim;
    const changed = newRun || sim.now !== this.lastTime || limiting !== this.lastLimiting;
    if (!this.visible) {
      this.lastSim = null; // Jump to the current state when it is visible again.
      return;
    }
    if (!changed && !this.dirty && !this.moving) return;
    this.lastSim = sim;
    this.lastTime = sim.now;
    this.lastLimiting = limiting;
    this.dirty = false;

    this.updateStock(sim);
    this.updateTrucks(sim, newRun ? 1 : 1 - Math.exp(-elapsed / Math.min(0.12, 4 / speed)));
    this.updateLimit(limiting);
    this.renderer.render(this.scene, this.camera);
    if (this.quality.add(elapsed)) this.applyQuality();
  }

  /** Moves the camera back to where the whole depot is in view. */
  resetView(): void {
    this.userMovedCamera = false;
    if (!this.layout) return;
    const { road, front, back, warehouse } = this.layout;
    // Outline of what must be visible: around the destinations, and above the warehouse.
    const outline: THREE.Vector3[] = [];
    for (let i = 0; i < 48; i++) {
      const { x, z, heading } = road(i / 48);
      outline.push(new THREE.Vector3(x - Math.cos(heading) * 4.6, 0, z + Math.sin(heading) * 4.6));
    }
    outline.push(new THREE.Vector3(warehouse.x, 5.5, -warehouse.depth));

    const right = new THREE.Vector3(0, 1, 0).cross(VIEW_DIRECTION).normalize();
    const up = VIEW_DIRECTION.clone().cross(right);
    const vertical = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const horizontal = vertical * this.camera.aspect;
    const target = new THREE.Vector3(0, 0, (front + back) / 2);
    const point = new THREE.Vector3();
    let distance = 0;
    // Alternate between the closest distance that fits and centring the outline.
    for (let pass = 0; pass < 8; pass++) {
      distance = 0;
      for (const corner of outline) {
        point.copy(corner).sub(target);
        const depth = point.dot(VIEW_DIRECTION);
        distance = Math.max(
          distance,
          depth + Math.abs(point.dot(right)) / horizontal,
          depth + Math.abs(point.dot(up)) / vertical,
        );
      }
      const x: number[] = [];
      const y: number[] = [];
      for (const corner of outline) {
        point.copy(corner).sub(target);
        const scale = distance - point.dot(VIEW_DIRECTION);
        x.push(point.dot(right) / scale);
        y.push(point.dot(up) / scale);
      }
      const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
      target.addScaledVector(right, middle(x) * distance).addScaledVector(up, middle(y) * distance);
    }
    const pixelsPerUnit = this.container.clientHeight / (2 * distance * vertical);
    for (const label of this.labels) label.fit(pixelsPerUnit);
    this.controls.minDistance = distance * 0.3;
    this.controls.maxDistance = distance * 1.6;
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(VIEW_DIRECTION, distance);
    this.controls.update();
    this.dirty = true;
  }

  /** Values under 1 come closer. */
  zoom(factor: number): void {
    this.userMovedCamera = true;
    this.camera.position.sub(this.controls.target).multiplyScalar(factor).add(this.controls.target);
    this.controls.update();
    this.dirty = true;
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    this.visibilityObserver.disconnect();
    this.controls.dispose();
    this.clearSite();
    this.box.dispose();
    this.chassis.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (!this.userMovedCamera) this.resetView();
    this.dirty = true;
  }

  private applyQuality(): void {
    const { pixelRatio, shadows } = QUALITY[this.quality.level]!;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatio));
    this.renderer.shadowMap.enabled = shadows;
    this.sun.castShadow = shadows;
    for (const material of Object.values(this.materials)) material.needsUpdate = true;
    this.dirty = true;
  }

  private clearSite(): void {
    for (const item of this.disposables) item.dispose();
    this.disposables = [];
    this.labels = [];
    this.site.clear();
  }

  private addBox(
    material: THREE.Material,
    size: Triple,
    position: Triple,
    parent: THREE.Object3D = this.site,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(this.box, material);
    mesh.scale.set(...size);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** Fixed boxes of one material, drawn together. */
  private addFixedBoxes(material: THREE.Material, boxes: FixedBox[]): void {
    const mesh = new THREE.InstancedMesh(this.box, material, boxes.length);
    const object = new THREE.Object3D();
    boxes.forEach(({ size, position, turn = 0 }, i) => {
      object.scale.set(...size);
      object.position.set(...position);
      object.rotation.y = turn;
      object.updateMatrix();
      mesh.setMatrixAt(i, object.matrix);
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.site.add(mesh);
    this.disposables.push(mesh);
  }

  private addLabel(label: Label, x: number, y: number, z: number): Label {
    label.sprite.position.set(x, y, z);
    this.site.add(label.sprite);
    this.registerLabel(label);
    return label;
  }

  private registerLabel(label: Label): void {
    this.labels.push(label);
    this.disposables.push(label);
  }

  private buildSite(sim: Simulation): void {
    this.clearSite();
    const layout = createLayout(sim.params);
    this.layout = layout;
    const { materials, palette } = this;
    const { x: left, width, depth } = layout.warehouse;
    const { halfWidth, front, back } = layout;
    const centre = (front + back) / 2;

    for (const [material, from, to, y] of [
      [materials.yard, null, 0, 0],
      [materials.road, -1.3, 1.3, 0.02],
    ] as const) {
      const ground = new THREE.Mesh(this.groundGeometry(layout, from, to, y), material);
      ground.receiveShadow = true;
      this.site.add(ground);
    }

    // Warehouse without a roof, so the stock is visible.
    this.addFixedBoxes(materials.door, [
      { size: [width, 0.1, depth], position: [left, 0, -depth / 2] },
      ...layout.docks.map(
        ({ x }): FixedBox => ({ size: [2.4, 1.7, 0.1], position: [x, 0.85, 0.16] }),
      ),
    ]);
    this.addFixedBoxes(materials.wall, [
      { size: [width, 2.6, 0.3], position: [left, 1.3, -depth] },
      { size: [0.3, 2.6, depth], position: [left - width / 2, 1.3, -depth / 2] },
      { size: [0.3, 2.6, depth], position: [left + width / 2, 1.3, -depth / 2] },
      { size: [width, 2, 0.3], position: [left, 1, 0] },
    ]);
    this.addFixedBoxes(
      materials.destination,
      layout.destinations.map(({ x, z, heading }) => ({
        size: [1.8, 1.4, 1.8],
        position: [x, 0.7, z],
        turn: heading,
      })),
    );

    const plain = { color: palette.ink, background: palette.surface };
    this.pads = layout.docks.map((dock, i) => {
      this.addLabel(new Label(plain, 1.15), dock.x, 2.6, 0.2).set(this.texts.dock(i));
      return this.addBox(materials.pad, [2.9, 0.06, 4.8], [dock.x, 0, 2.6]);
    });

    const step = 0.95;
    const columns = Math.floor((width - 1.6) / step);
    const rows = 5;
    this.stock = new THREE.InstancedMesh(this.box, materials.stock, MAX_STOCK);
    this.stock.castShadow = true;
    this.stock.count = 0;
    this.stock.frustumCulled = false;
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < MAX_STOCK; i++) {
      const layer = Math.floor(i / (columns * rows));
      const place = i % (columns * rows);
      const column = Math.floor(place / rows);
      matrix.makeScale(0.72, 0.72, 0.72).setPosition(
        left + (column - (columns - 1) / 2) * step,
        0.42 + layer * 0.75,
        -depth + 1.2 + (place % rows) * step,
      );
      this.stock.setMatrixAt(i, matrix);
    }
    this.stockPlaces = MAX_STOCK;
    this.site.add(this.stock);
    this.disposables.push(this.stock);
    this.stockLabel = this.addLabel(new Label(plain, 1.6), left, 4.4, -depth);

    this.trucks = sim.trucks.map((truck) => this.buildTruck(truck.id));

    const alert = { color: '#ffffff', background: palette.critical };
    // Between the waiting trucks and the road, where it hides nothing.
    this.limitLabel = this.addLabel(new Label(alert, 1.8), 0, 0.3, front - 1.8);

    // The shadow covers just the site.
    const reach = Math.max(halfWidth, (front - back) / 2) + 6;
    this.sun.position.set(-reach * 0.6, reach * 1.5, centre + reach * 0.5);
    this.sun.target.position.set(0, 0, centre);
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.002;
    Object.assign(this.sun.shadow.camera, {
      left: -reach,
      right: reach,
      top: reach,
      bottom: -reach,
      near: 1,
      far: reach * 4,
    });
    this.sun.shadow.camera.updateProjectionMatrix();
    // Only trucks move, so nothing else needs its position recalculated.
    for (const object of this.site.children) {
      if (this.trucks.some(({ group }) => group === object)) continue;
      object.updateMatrix();
      object.matrixAutoUpdate = false;
    }
    this.lastSim = null;
  }

  private buildTruck(id: number): TruckObject {
    const { materials, palette } = this;
    const group = new THREE.Group();
    // Red plate on the ground, shown when the vehicles limit the flow.
    const mark = this.addBox(materials.mark, [2.6, 0.06, 4.8], [0, 0.05, 0], group);
    mark.castShadow = false;
    const chassis = new THREE.Mesh(this.chassis, materials.chassis);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    group.add(chassis);
    const cab = this.addBox(materials.idle, [1.6, 1.4, 1], [0, 1.2, 1.45], group);
    const cargo = this.addBox(materials.unit, [1.4, 1.1, 1], [0, 1.15, 0], group);

    const label = new Label({ color: palette.ink, background: 'transparent' }, 1.5);
    label.set(`${id + 1}`);
    label.sprite.position.set(0, 2.6, 1.2);
    group.add(label.sprite);
    this.registerLabel(label);

    this.site.add(group);
    return { group, cab, cargo, mark };
  }

  /** Flat strip along the road, between two distances from its centre line; null fills the inside. */
  private groundGeometry(
    layout: Layout,
    from: number | null,
    to: number,
    y: number,
  ): THREE.BufferGeometry {
    const steps = 160;
    const positions: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const { x, z, heading } = layout.road(i / steps);
      const at = (side: number) => [x - Math.cos(heading) * side, y, z + Math.sin(heading) * side];
      positions.push(...(from === null ? [0, y, (layout.front + layout.back) / 2] : at(from)), ...at(to));
      if (i < steps) {
        const a = 2 * i;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3),
    );
    geometry.setIndex(index);
    this.disposables.push(geometry);
    return geometry;
  }

  private updateStock(sim: Simulation): void {
    this.stock.count = Math.min(sim.warehouse.length, this.stockPlaces);
    this.stockLabel.set(this.texts.waiting(sim.warehouse.length));
  }

  /** `blend` is 1 to jump to the new place, less to glide towards it. */
  private updateTrucks(sim: Simulation, blend: number): void {
    this.moving = false;
    this.trucks.forEach((object, id) => {
      const { pose, load } = truckView(this.layout, sim, id);
      this.moveTowards(object.group, pose, blend);
      object.cab.material = this.materials[sim.trucks[id]!.status];
      const length = 2.7 * load;
      object.cargo.visible = load > 0;
      object.cargo.scale.z = Math.max(0.01, length);
      object.cargo.position.z = -1.95 + length / 2;
    });
  }

  private moveTowards(group: THREE.Group, pose: Pose, blend: number): void {
    const dx = pose.x - group.position.x;
    const dz = pose.z - group.position.z;
    const difference = pose.heading - group.rotation.y;
    const turn = Math.atan2(Math.sin(difference), Math.cos(difference));
    const arrived = Math.abs(dx) + Math.abs(dz) + Math.abs(turn) < 0.02;
    const share = arrived ? 1 : blend;
    if (share < 1) this.moving = true;
    group.position.x += dx * share;
    group.position.z += dz * share;
    group.rotation.y += turn * share;
  }

  private updateLimit(limiting: FrameInput['limiting']): void {
    const docks = limiting === 'docks';
    const trucks = limiting === 'trucks';
    for (const pad of this.pads) pad.material = docks ? this.materials.mark : this.materials.pad;
    for (const { mark } of this.trucks) mark.visible = trucks;
    this.limitLabel.sprite.visible = limiting !== null;
    if (limiting) this.limitLabel.set(this.texts.limiting[limiting]);
  }
}
