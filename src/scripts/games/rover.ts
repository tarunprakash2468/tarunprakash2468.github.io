import {
  AmbientLight,
  BoxGeometry,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
} from 'three';
import type { GameContext, GameModule } from './types';
import { buildFlame, buildMementos, type Memento } from './rover/mementos';
import { add, box, buildRover, WHEEL_RADIUS } from './rover/models';
import { Palette } from './rover/palette';
// Inlined on purpose: a plain import makes Astro add these styles to every page.
import css from './rover/rover.css?inline';
import { PADS, Terrain, WORLD_RADIUS, type Obstacle, type Spot } from './rover/terrain';

/* ---------- Tuning: meters, seconds, and percent of battery ---------- */

const STEP = 1 / 60;
const TOP_SPEED = 9;
const BOOST_SPEED = 15;
const REVERSE_SPEED = 4;
const ACCELERATION = 9;
const BRAKING = 14;
const TURN_RATE = 1.9;
/** Low, so a crater rim taken at speed is a jump. */
const GRAVITY = 5;
const ROVER_RADIUS = 1.2;

const IDLE_DRAIN = 0.8;
const DRIVE_DRAIN = 1.4;
const BOOST_DRAIN = 3;
const CELL_CHARGE = 30;
const CELL_COUNT = 12;
const LOW_BATTERY = 25;

const FIND_REACH = 5;
const CELL_REACH = 3;

const DEVIL_COUNT = 4;
const DEVIL_SPEED = 4.5;
const DEVIL_REACH = 2.6;
/** Dust devils drift toward a rover that comes this close. */
const DEVIL_SIGHT = 14;
const DEVIL_HIT = 12;
const CRASH_HIT = 5;
const CRASH_SPEED = 6;
const SPIN_TIME = 0.9;
const SAFE_TIME = 2.5;

const TRACK_COUNT = 360;
const SPARK_COUNT = 90;
const RADAR_RANGE = 60;
const NARROW = 480;
const BEST_KEY = 'rover-best';

type State = 'ready' | 'playing' | 'paused' | 'won' | 'over';
type Control = 'forward' | 'back' | 'left' | 'right' | 'boost';

const KEYS: Record<string, Control> = {
  ArrowUp: 'forward',
  KeyW: 'forward',
  ArrowDown: 'back',
  KeyS: 'back',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'boost',
};

/* ---------- Helpers ---------- */

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** Frame-rate independent easing toward a target. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  if (node instanceof HTMLButtonElement) node.type = 'button';
  return node;
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** Fastest full collection, in whole seconds. 0 when there is none. */
function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(seconds: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(seconds));
  } catch {
    // Storage can be blocked. The best time then lasts for one game.
  }
}

/* ---------- Game ---------- */

function start(ctx: GameContext, signal: AbortSignal): () => void {
  const { container, reducedMotion } = ctx;

  // Throws when WebGL is unavailable, so create it before anything else.
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.className = 'rover-scene';
  canvas.setAttribute('aria-hidden', 'true');

  const palette = new Palette(container);
  const terrain = new Terrain(palette);
  const scene = new Scene();
  const fog = new Fog(0, 36, 112);
  scene.background = palette.sky;
  scene.fog = fog;
  scene.add(...terrain.objects);

  // A low sun gives the relief its shading.
  const sun = new DirectionalLight(0xffffff, 2.5);
  const sunOffset = new Vector3(-22, 26, 16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 90 });
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target, new AmbientLight(0xffffff, 1.4));

  /* Things in the world */

  const model = buildRover(palette);
  scene.add(model.root);

  interface Find extends Spot {
    memento: Memento;
    beam: Mesh;
    flame: Group;
    heading: number;
    found: boolean;
    /** Seconds since it was found. */
    age: number;
  }
  const beamShape = new CylinderGeometry(0.07, 0.07, 26, 6).translate(0, 13, 0);
  const finds: Find[] = buildMementos(palette)
    .slice(0, PADS.length)
    .map((memento) => {
      const beam = new Mesh(beamShape, palette.beam);
      const flame = buildFlame(palette.beam);
      memento.root.add(flame);
      scene.add(memento.root, beam);
      return { memento, beam, flame, x: 0, z: 0, heading: 0, found: false, age: 0 };
    });

  interface Cell extends Spot {
    root: Group;
    taken: boolean;
  }
  const cells: Cell[] = Array.from({ length: CELL_COUNT }, () => {
    const root = new Group();
    const tilted = new Group();
    tilted.rotation.x = 0.5;
    add(tilted, palette, box(1.3, 0.1, 1.3), palette.accent);
    for (const n of [-0.32, 0, 0.32]) {
      add(tilted, palette, box(0.03, 0.12, 1.3), palette.paper, { at: [n, 0, 0], edges: 0 });
      add(tilted, palette, box(1.3, 0.12, 0.03), palette.paper, { at: [0, 0, n], edges: 0 });
    }
    root.add(tilted);
    scene.add(root);
    return { root, taken: false, x: 0, z: 0 };
  });

  interface Devil extends Spot {
    root: Group;
    heading: number;
  }
  const hoops = [0, 1, 2, 3, 4, 5].map((i) =>
    new TorusGeometry(0.35 + i * 0.32, 0.05 + i * 0.02, 5, 18).rotateX(Math.PI / 2),
  );
  const devils: Devil[] = Array.from({ length: DEVIL_COUNT }, () => {
    const root = new Group();
    hoops.forEach((hoop, i) => {
      const ring = new Mesh(hoop, palette.dust);
      ring.position.y = 0.3 + i * 0.75;
      root.add(ring);
    });
    scene.add(root);
    return { root, heading: 0, x: 0, z: 0 };
  });

  const nowhere = new Matrix4().makeScale(0, 0, 0);
  const pool = (geometry: BufferGeometry, material: Palette['track' | 'beam'], count: number) => {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, nowhere);
    scene.add(mesh);
    return mesh;
  };
  const tracks = pool(new PlaneGeometry(0.24, 0.16).rotateX(-Math.PI / 2), palette.track, TRACK_COUNT);
  const sparkMesh = pool(new BoxGeometry(0.16, 0.16, 0.16), palette.beam, SPARK_COUNT);
  const sparks = Array.from({ length: SPARK_COUNT }, () => ({
    at: new Vector3(),
    velocity: new Vector3(),
    life: 0,
  }));

  // A ring marks a pad whose memento has been picked up.
  const padRing = new RingGeometry(2.6, 2.8, 48).rotateX(-Math.PI / 2);
  const padRings = finds.map(() => {
    const ring = new Mesh(padRing, palette.accent);
    scene.add(ring);
    return ring;
  });

  const camera = new PerspectiveCamera(48, 1, 0.1, 240);

  /* ---------- Page elements ---------- */

  const hud = html('div', 'rover-hud');
  const foundText = html('span');
  const battery = html('span', 'rover-battery', 'Battery');
  battery.append(html('span'));
  const timeText = html('span');
  const pauseButton = html('button', 'text-button', 'Pause');
  hud.append(foundText, battery, timeText, pauseButton);

  const view = html('div', 'rover-view');
  const radar = html('canvas', 'rover-radar');
  radar.setAttribute('aria-hidden', 'true');
  const pen = radar.getContext('2d');
  const toast = html('p', 'rover-toast');
  toast.setAttribute('aria-hidden', 'true');
  toast.hidden = true;
  const stick = html('div', 'rover-stick');
  stick.hidden = true;
  const boostButton = html('button', 'rover-boost', 'Boost');

  const panel = html('div', 'rover-panel');
  const title = html('p', 'rover-title');
  const note = html('p');
  const action = html('button');
  panel.append(title, note, action);
  view.append(canvas, radar, toast, stick, boostButton, panel);

  const status = html('p', 'visually-hidden');
  status.setAttribute('role', 'status');
  container.append(hud, view, status);

  /* ---------- State ---------- */

  const rover = {
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    speed: 0,
    steer: 0,
    rise: 0,
    airborne: false,
    boosting: false,
    /** Seconds left of spinning out, and of not being hit again. */
    spin: 0,
    safe: 0,
  };
  let state: State = 'ready';
  let charge = 100;
  let elapsed = 0;
  let sinceWin = 0;
  let toastLeft = 0;
  let shake = 0;
  let warned = false;
  let best = readBest();
  let clutter: Obstacle[] = [];
  const held = new Set<Control>();
  let drag: { id: number; x: number; y: number; steer: number; throttle: number } | undefined;

  const foundCount = () => finds.filter(({ found }) => found).length;

  function newGame(): void {
    const pads = shuffled(PADS);
    finds.forEach((find, i) => {
      const pad = pads[i] ?? { x: 0, z: 0 };
      // Turned a little off center, so the first look shows more than a flat front.
      const heading = Math.atan2(-pad.x, -pad.z) + 0.6;
      Object.assign(find, { x: pad.x, z: pad.z, heading, found: false, age: 0 });
      const y = terrain.height(pad.x, pad.z);
      const { root } = find.memento;
      root.visible = true;
      root.scale.setScalar(1);
      root.position.set(pad.x, y, pad.z);
      root.rotation.set(0, heading, 0);
      find.flame.visible = false;
      find.beam.visible = true;
      find.beam.position.set(pad.x, y, pad.z);
      const ring = padRings[i];
      ring?.position.set(pad.x, y + 0.08, pad.z);
      if (ring) ring.visible = false;
    });

    const spots: Spot[] = [];
    let spacing = 20;
    while (spots.length < CELL_COUNT) {
      const angle = Math.random() * Math.PI * 2;
      const reach = 14 + Math.sqrt(Math.random()) * 58;
      const spot = { x: Math.sin(angle) * reach, z: Math.cos(angle) * reach };
      const clear =
        spots.every((other) => distance(other, spot) > spacing) &&
        PADS.every((pad) => distance(pad, spot) > 9) &&
        terrain.boulders.every((rock) => distance(rock, spot) > rock.radius + 2.5);
      if (clear) spots.push(spot);
      // Settle for less room rather than search forever.
      else spacing *= 0.998;
    }
    cells.forEach((cell, i) => {
      Object.assign(cell, spots[i], { taken: false });
      cell.root.visible = true;
      cell.root.position.set(cell.x, terrain.height(cell.x, cell.z) + 1.2, cell.z);
    });

    const turn = Math.random() * Math.PI * 2;
    devils.forEach((devil, i) => {
      const angle = turn + (i / DEVIL_COUNT) * Math.PI * 2;
      const reach = i % 2 ? 30 : 48;
      devil.x = Math.sin(angle) * reach;
      devil.z = Math.cos(angle) * reach;
      devil.heading = Math.random() * Math.PI * 2;
    });

    for (let i = 0; i < TRACK_COUNT; i++) tracks.setMatrixAt(i, nowhere);
    tracks.instanceMatrix.needsUpdate = true;
    for (const spark of sparks) spark.life = 0;

    Object.assign(rover, {
      x: 0,
      y: terrain.height(0, 0),
      z: 0,
      heading: Math.PI,
      speed: 0,
      steer: 0,
      rise: 0,
      airborne: false,
      boosting: false,
      spin: 0,
      safe: 0,
    });
    clutter = [...terrain.boulders];
    charge = 100;
    elapsed = 0;
    sinceWin = 0;
    toastLeft = 0;
    shake = 0;
    warned = false;
    snapCamera = true;
  }

  function showPanel(heading: string, text: string, button: string): void {
    title.textContent = heading;
    note.textContent = text;
    action.textContent = button;
    status.textContent = `${heading}. ${text}`;
    panel.hidden = false;
    pauseButton.hidden = true;
    if (container.contains(document.activeElement)) action.focus({ preventScroll: true });
  }

  function letGo(): void {
    held.clear();
    drag = undefined;
    stick.hidden = true;
    boostButton.removeAttribute('data-held');
  }

  function play(): void {
    if (state === 'playing' || state === 'won') return;
    if (state === 'over') newGame();
    letGo();
    state = 'playing';
    status.textContent = '';
    panel.hidden = true;
    pauseButton.hidden = false;
    container.focus({ preventScroll: true });
  }

  function pause(): void {
    if (state !== 'playing') return;
    letGo();
    state = 'paused';
    showPanel('Paused', `${foundCount()} of ${finds.length} found in ${clock(elapsed)}`, 'Resume');
  }

  function finish(): void {
    letGo();
    state = 'over';
    toast.hidden = true;
    const found = foundCount();
    if (found < finds.length) {
      showPanel('Battery dead', `You found ${found} of ${finds.length} mementos.`, 'Play again');
      return;
    }
    const time = Math.floor(elapsed);
    const record = !best || time < best;
    if (record) {
      best = time;
      saveBest(best);
    }
    const result = record ? 'New best time' : `Best ${clock(best)}`;
    showPanel('All mementos found', `Time ${clock(time)}. ${result}`, 'Play again');
  }

  function announce(text: string): void {
    toast.textContent = text;
    toast.hidden = false;
    toastLeft = 2.2;
    status.textContent = text;
  }

  /* ---------- Rules ---------- */

  let nextSpark = 0;
  function burst(x: number, y: number, z: number, count: number, force: number): void {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const spark = sparks[nextSpark];
      nextSpark = (nextSpark + 1) % SPARK_COUNT;
      if (!spark) return;
      const angle = Math.random() * Math.PI * 2;
      const out = Math.random() * force;
      spark.at.set(x, y, z);
      spark.velocity.set(Math.cos(angle) * out, (0.4 + Math.random()) * force, Math.sin(angle) * out);
      spark.life = 0.5 + Math.random() * 0.6;
    }
  }

  function hit(cost: number): void {
    charge = Math.max(0, charge - cost);
    rover.safe = SAFE_TIME;
    if (!reducedMotion) shake = 0.5;
  }

  function drive(dt: number, live: boolean): void {
    const dead = !live;
    const throttle = dead
      ? 0
      : (drag?.throttle ?? Number(held.has('forward')) - Number(held.has('back')));
    const steer = dead ? 0 : (drag?.steer ?? Number(held.has('right')) - Number(held.has('left')));
    // Boost alone drives forward too, so a thumb on it is enough.
    rover.boosting = !dead && held.has('boost') && throttle >= 0;
    const push = rover.boosting ? 1 : throttle;

    rover.spin = Math.max(0, rover.spin - dt);
    rover.safe = Math.max(0, rover.safe - dt);

    const facingX = Math.sin(rover.heading);
    const facingZ = Math.cos(rover.heading);
    if (!rover.airborne) {
      const slope =
        terrain.height(rover.x + facingX, rover.z + facingZ) -
        terrain.height(rover.x - facingX, rover.z - facingZ);
      const top = push < 0 ? REVERSE_SPEED : rover.boosting ? BOOST_SPEED : TOP_SPEED;
      const goal = rover.spin > 0 ? 0 : push * top * clamp(1 - slope * Math.sign(push) * 0.35, 0.45, 1.3);
      const slowing = push === 0 || Math.sign(goal) !== Math.sign(rover.speed || goal);
      const change = (slowing ? BRAKING : ACCELERATION * (rover.boosting ? 1.6 : 1)) * dt;
      rover.speed += clamp(goal - rover.speed, -change, change);
    }

    rover.steer += (steer - rover.steer) * ease(9, dt);
    // Turns on the spot slowly, turns best at a moderate speed, and mirrors in reverse.
    const grip = (0.4 + 0.6 * Math.min(1, Math.abs(rover.speed) / 3)) * (rover.airborne ? 0.35 : 1);
    const reverse = rover.speed < -0.2 ? -1 : 1;
    rover.heading -= rover.steer * TURN_RATE * grip * reverse * dt;
    if (rover.spin > 0 && !reducedMotion) rover.heading += ((Math.PI * 2) / SPIN_TIME) * dt;
    rover.heading = wrapAngle(rover.heading);

    const beforeX = rover.x;
    const beforeZ = rover.z;
    rover.x += Math.sin(rover.heading) * rover.speed * dt;
    rover.z += Math.cos(rover.heading) * rover.speed * dt;

    for (const { x, z, radius } of clutter) {
      const dx = rover.x - x;
      const dz = rover.z - z;
      const gap = Math.hypot(dx, dz) || 1e-3;
      const least = radius + ROVER_RADIUS;
      // A high enough jump clears a boulder.
      if (gap >= least || rover.y > terrain.height(x, z) + radius + 0.4) continue;
      rover.x = x + (dx / gap) * least;
      rover.z = z + (dz / gap) * least;
      const headOn = -(dx * Math.sin(rover.heading) + dz * Math.cos(rover.heading)) / gap;
      if (rover.speed * headOn > CRASH_SPEED) {
        if (rover.safe === 0 && live) hit(CRASH_HIT);
        burst(rover.x, rover.y + 0.6, rover.z, 10, 3);
        rover.speed *= -0.35;
      }
    }
    const reach = Math.hypot(rover.x, rover.z);
    if (reach > WORLD_RADIUS) {
      rover.x *= WORLD_RADIUS / reach;
      rover.z *= WORLD_RADIUS / reach;
    }

    // Keep only the speed the rover really had, so a wall stops it.
    const moved =
      ((rover.x - beforeX) * Math.sin(rover.heading) + (rover.z - beforeZ) * Math.cos(rover.heading)) / dt;
    if (Math.abs(moved) < Math.abs(rover.speed) && moved * rover.speed >= 0) rover.speed = moved;

    // Leave the ground when it falls away faster than the rover does.
    const ground = terrain.height(rover.x, rover.z);
    const fall = rover.rise - GRAVITY * dt;
    const flight = rover.y + fall * dt;
    if (flight > ground + 0.002) {
      rover.airborne = flight > ground + 0.12;
      rover.rise = fall;
      rover.y = flight;
    } else {
      if (rover.airborne && fall < -3) burst(rover.x, ground, rover.z, 8, 2);
      rover.airborne = false;
      rover.rise = (ground - rover.y) / dt;
      rover.y = ground;
      layTracks(Math.hypot(rover.x - beforeX, rover.z - beforeZ));
    }

    if (live) {
      const effort = Math.abs(push);
      charge -= (IDLE_DRAIN + DRIVE_DRAIN * effort + (rover.boosting ? BOOST_DRAIN : 0)) * dt;
      charge = Math.max(0, charge);
    }
  }

  let trackIndex = 0;
  let sinceTrack = 0;
  function layTracks(travelled: number): void {
    sinceTrack += travelled;
    if (sinceTrack < 0.32) return;
    sinceTrack = 0;
    if (rover.boosting) burst(rover.x - Math.sin(rover.heading), rover.y + 0.2, rover.z - Math.cos(rover.heading), 1, 1.6);
    for (const side of [-0.84, 0.84]) {
      const x = rover.x + Math.cos(rover.heading) * side - Math.sin(rover.heading) * 0.9;
      const z = rover.z - Math.sin(rover.heading) * side - Math.cos(rover.heading) * 0.9;
      tracks.setMatrixAt(trackIndex, terrain.decal(x, z, rover.heading, 0.03));
      trackIndex = (trackIndex + 1) % TRACK_COUNT;
    }
    tracks.instanceMatrix.needsUpdate = true;
  }

  function moveDevils(dt: number, live: boolean): void {
    for (const devil of devils) {
      const away = distance(devil, rover);
      const outside = Math.hypot(devil.x, devil.z) > WORLD_RADIUS - 12;
      const goal = outside
        ? Math.atan2(-devil.x, -devil.z)
        : away < DEVIL_SIGHT && rover.safe === 0
          ? Math.atan2(rover.x - devil.x, rover.z - devil.z)
          : devil.heading + (Math.random() - 0.5) * 3;
      devil.heading += clamp(wrapAngle(goal - devil.heading), -1.4 * dt, 1.4 * dt);
      devil.x += Math.sin(devil.heading) * DEVIL_SPEED * dt;
      devil.z += Math.cos(devil.heading) * DEVIL_SPEED * dt;
      if (live && rover.safe === 0 && away < DEVIL_REACH && rover.y < terrain.height(devil.x, devil.z) + 3) {
        hit(DEVIL_HIT);
        rover.spin = SPIN_TIME;
        burst(rover.x, rover.y + 0.8, rover.z, 16, 4);
        announce(`Dust devil, −${DEVIL_HIT}%`);
      }
    }
  }

  function collect(): void {
    for (const cell of cells) {
      if (cell.taken || distance(cell, rover) > CELL_REACH) continue;
      cell.taken = true;
      cell.root.visible = false;
      charge = Math.min(100, charge + CELL_CHARGE);
      if (charge > LOW_BATTERY) warned = false;
      burst(cell.x, rover.y + 1, cell.z, 8, 2.5);
      status.textContent = `Solar cell. Battery ${Math.round(charge)} percent.`;
    }
    finds.forEach((find, i) => {
      if (find.found || distance(find, rover) > FIND_REACH) return;
      find.found = true;
      find.beam.visible = false;
      const ring = padRings[i];
      if (ring) ring.visible = true;
      const { exit, name } = find.memento;
      if (exit === 'hop') clutter.push({ x: find.x, z: find.z, radius: 1.6 });
      else if (reducedMotion) find.memento.root.visible = false;
      // Vehicles leave away from the rover, not through it.
      else if (exit === 'drive') find.heading = Math.atan2(find.x - rover.x, find.z - rover.z);
      burst(find.x, terrain.height(find.x, find.z) + 1, find.z, 24, 5);
      announce(name);
      status.textContent = `${name}. ${foundCount()} of ${finds.length} found.`;
    });
  }

  function tick(dt: number): void {
    const live = state === 'playing';
    drive(dt, live);
    moveDevils(dt, live);
    if (!live) return;
    elapsed += dt;
    collect();
    if (foundCount() === finds.length) {
      state = 'won';
      pauseButton.hidden = true;
      return;
    }
    if (charge < LOW_BATTERY && !warned) {
      warned = true;
      announce('Low battery');
    }
    // Momentum can still carry the rover to one last solar cell.
    if (charge === 0 && Math.abs(rover.speed) < 0.3) finish();
  }

  /* ---------- Drawing ---------- */

  const up = new Vector3();
  const forward = new Vector3();
  const side = new Vector3();
  const basis = new Matrix4();
  const attitude = new Quaternion();
  const point = new Vector3();

  function poseRover(dt: number, snap: boolean): void {
    if (rover.airborne) up.set(0, 1, 0);
    else terrain.normal(rover.x, rover.z, up);
    forward.set(Math.sin(rover.heading), 0, Math.cos(rover.heading));
    forward.addScaledVector(up, -forward.dot(up)).normalize();
    side.crossVectors(up, forward);
    attitude.setFromRotationMatrix(basis.makeBasis(side, up, forward));
    const { root, wheels, mast } = model;
    root.position.set(rover.x, rover.y, rover.z);
    if (snap) root.quaternion.copy(attitude);
    else root.quaternion.slerp(attitude, ease(rover.airborne ? 2 : 12, dt));
    root.updateMatrixWorld();

    // Each wheel follows the ground on its own, as on a rocker-bogie suspension.
    for (const { mount, spin, x, z, steers } of wheels) {
      point.set(x, 0, z).applyMatrix4(root.matrixWorld);
      const rise = terrain.height(point.x, point.z) - point.y;
      mount.position.y = WHEEL_RADIUS + clamp(rise, -0.22, 0.28);
      mount.rotation.y = -rover.steer * steers * 0.45;
      spin.rotation.x += (rover.speed * dt) / WHEEL_RADIUS;
    }
    mast.rotation.y += (-rover.steer * 0.6 - mast.rotation.y) * (snap ? 1 : ease(4, dt));
  }

  /** Found mementos leave: rockets launch, vehicles drive off, the rest hop in place. */
  function poseFinds(dt: number): void {
    for (const find of finds) {
      if (!find.found || reducedMotion) continue;
      const { root, exit } = find.memento;
      if (!root.visible) continue;
      find.age += dt;
      const t = Math.max(0, find.age - 0.35);
      const ground = terrain.height(find.x, find.z);
      if (exit === 'launch') {
        find.flame.visible = find.age > 0.15;
        find.flame.scale.set(1, 0.8 + Math.random() * 0.5, 1);
        root.position.y = ground + 2.4 * t * t;
        if (t > 0 && t < 1.6) burst(find.x, ground + 0.3, find.z, 1, 4);
        if (root.position.y > 130) root.visible = false;
      } else if (exit === 'drive') {
        const travelled = Math.min(4 * t * t, 14 * t);
        const x = find.x + Math.sin(find.heading) * travelled;
        const z = find.z + Math.cos(find.heading) * travelled;
        root.position.set(x, terrain.height(x, z), z);
        root.rotation.x = Math.atan2(
          terrain.height(x - Math.sin(find.heading), z - Math.cos(find.heading)) -
            terrain.height(x + Math.sin(find.heading), z + Math.cos(find.heading)),
          2,
        );
        root.rotation.order = 'YXZ';
        root.rotation.y += wrapAngle(find.heading - root.rotation.y) * ease(7, dt);
        if (Math.hypot(x, z) > WORLD_RADIUS + 14) root.visible = false;
      } else {
        const hop = Math.min(1, find.age / 0.9);
        root.position.y = ground + Math.sin(hop * Math.PI) * 1.6;
        root.rotation.y = find.heading + hop * hop * (3 - 2 * hop) * Math.PI * 2;
      }
    }
  }

  const sparkMatrix = new Matrix4();
  function poseSparks(dt: number): void {
    sparks.forEach((spark, i) => {
      if (spark.life <= 0) {
        sparkMesh.setMatrixAt(i, nowhere);
        return;
      }
      spark.life -= dt;
      spark.velocity.y -= GRAVITY * dt;
      spark.at.addScaledVector(spark.velocity, dt);
      const size = clamp(spark.life * 1.6, 0.05, 1);
      sparkMatrix.makeScale(size, size, size).setPosition(spark.at);
      sparkMesh.setMatrixAt(i, sparkMatrix);
    });
    sparkMesh.instanceMatrix.needsUpdate = true;
  }

  let spinning = 0;
  function poseProps(dt: number): void {
    spinning += dt;
    for (const { root, taken } of cells) {
      if (!taken && !reducedMotion) root.rotation.y = spinning * 1.4;
    }
    for (const { root, x, z } of devils) {
      root.position.set(x, terrain.height(x, z), z);
      root.children.forEach((hoop, i) => {
        // Hoops lean and wander around the axis, more toward the top.
        const phase = spinning * 6 - i * 0.7;
        hoop.position.x = Math.cos(phase) * 0.07 * i;
        hoop.position.z = Math.sin(phase) * 0.07 * i;
        hoop.rotation.set(Math.sin(phase) * 0.14, 0, Math.cos(phase) * 0.14);
      });
    }
  }

  let width = 1;
  let height = 1;
  let snapCamera = true;
  let cameraHeading = 0;
  const eye = new Vector3();
  const focus = new Vector3();
  const target = new Vector3();

  function placeCamera(dt: number): void {
    // Spinning out turns the rover, not the view.
    if (snapCamera) cameraHeading = rover.heading;
    else if (rover.spin === 0) {
      cameraHeading = wrapAngle(
        cameraHeading + wrapAngle(rover.heading - cameraHeading) * ease(3.4, dt),
      );
    }
    // Before the first game, circle the rover slowly.
    if (state === 'ready' && !reducedMotion) cameraHeading += spinning * 0.12;
    const back = width < NARROW ? 11.5 : 9.5;
    const lookX = Math.sin(cameraHeading);
    const lookZ = Math.cos(cameraHeading);
    eye.set(rover.x - lookX * back, 0, rover.z - lookZ * back);
    eye.y = Math.max(rover.y + 5, terrain.height(eye.x, eye.z) + 1.6);
    focus.set(rover.x + lookX * 5, rover.y + 1.9, rover.z + lookZ * 5);

    const snap = snapCamera || state === 'ready';
    const follow = snap ? 1 : ease(9, dt);
    if (snap) {
      camera.position.copy(eye);
      target.copy(focus);
    } else {
      camera.position.lerp(eye, follow);
      target.lerp(focus, follow);
    }
    if (state === 'ready') cameraHeading = rover.heading;
    shake = Math.max(0, shake - dt);
    camera.lookAt(target);
    if (shake > 0) camera.rotateZ(Math.sin(shake * 60) * shake * 0.05);

    const wide = width < NARROW ? 58 : 48;
    const fov = wide + (rover.boosting && !reducedMotion ? 9 : 0);
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * (snap ? 1 : ease(5, dt));
      camera.updateProjectionMatrix();
    }
    snapCamera = false;

    sun.target.position.set(rover.x + lookX * 12, rover.y, rover.z + lookZ * 12);
    sun.position.copy(sun.target.position).add(sunOffset);
  }

  /** Heading-up radar: warm squares are mementos, blue dots solar cells, hoops dust devils. */
  function drawRadar(): void {
    if (!pen) return;
    const ratio = Math.min(devicePixelRatio || 1, 3);
    const size = radar.clientWidth;
    if (radar.width !== Math.round(size * ratio)) radar.width = radar.height = Math.round(size * ratio);
    const colors = palette.css;
    const half = size / 2;
    const reach = half - 6;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, size, size);
    pen.lineWidth = 1;
    pen.globalAlpha = 0.86;
    pen.fillStyle = colors.sky;
    pen.beginPath();
    pen.arc(half, half, half - 1, 0, Math.PI * 2);
    pen.fill();
    pen.globalAlpha = 1;
    pen.strokeStyle = colors.line;
    pen.stroke();
    pen.beginPath();
    pen.arc(half, half, reach / 2, 0, Math.PI * 2);
    pen.stroke();

    const plot = (spot: Spot, pinned: boolean): [number, number] | undefined => {
      const away = distance(spot, rover) / RADAR_RANGE;
      if (away > 1 && !pinned) return undefined;
      const bearing = Math.atan2(spot.x - rover.x, spot.z - rover.z) - cameraHeading;
      const r = Math.min(1, away) * reach;
      return [half - Math.sin(bearing) * r, half - Math.cos(bearing) * r];
    };
    pen.fillStyle = colors.accent;
    for (const cell of cells) {
      const at = cell.taken ? undefined : plot(cell, false);
      if (!at) continue;
      pen.beginPath();
      pen.arc(...at, 2, 0, Math.PI * 2);
      pen.fill();
    }
    pen.strokeStyle = colors.muted;
    for (const devil of devils) {
      const at = plot(devil, false);
      if (!at) continue;
      pen.beginPath();
      pen.arc(...at, 3, 0, Math.PI * 2);
      pen.stroke();
    }
    pen.fillStyle = colors.warm;
    for (const find of finds) {
      // One that is out of range still shows its direction on the rim.
      const at = find.found ? undefined : plot(find, true);
      if (at) pen.fillRect(at[0] - 2.5, at[1] - 2.5, 5, 5);
    }
    pen.fillStyle = colors.ink;
    pen.beginPath();
    pen.moveTo(half, half - 5);
    pen.lineTo(half + 3.5, half + 4);
    pen.lineTo(half - 3.5, half + 4);
    pen.fill();
  }

  function updateHud(): void {
    setText(foundText, `Found ${foundCount()}/${finds.length}`);
    setText(timeText, clock(elapsed));
    battery.style.setProperty('--charge', (charge / 100).toFixed(3));
    battery.toggleAttribute('data-low', charge < LOW_BATTERY);
  }

  let theme = ctx.getTheme();
  function draw(dt: number): void {
    if (theme !== ctx.getTheme()) {
      theme = ctx.getTheme();
      palette.refresh();
    }
    fog.color.copy(palette.sky);
    poseRover(dt, snapCamera);
    poseFinds(dt);
    poseProps(dt);
    poseSparks(dt);
    placeCamera(dt);
    updateHud();
    drawRadar();
    renderer.render(scene, camera);
  }

  /* ---------- Input ---------- */

  const listen = { signal };

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const element = event.target instanceof Element ? event.target : null;
      const presses = event.code === 'Space' || event.key === 'Enter';
      // Let buttons keep their own keys, such as Enter on Pause or Exit game.
      if (presses && element?.closest('button, a, input')) return;

      const key = event.key.toLowerCase();
      const control = KEYS[event.code];
      if (key === 'q') {
        event.preventDefault();
        ctx.onExit(`Rover: ${foundCount()} of ${finds.length} mementos found.`);
      } else if (key === 'p') {
        event.preventDefault();
        if (event.repeat) return;
        if (state === 'playing') pause();
        else if (state === 'paused') play();
      } else if (state === 'playing' && control) {
        event.preventDefault();
        held.add(control);
      } else if (presses) {
        event.preventDefault();
        // Holding boost as the game ends must not start another one.
        if (!event.repeat) play();
      }
    },
    listen,
  );
  document.addEventListener(
    'keyup',
    (event) => {
      // macOS sends no keyup for a key released while Command is down.
      if (event.key === 'Meta') held.clear();
      const control = KEYS[event.code];
      if (control) held.delete(control);
    },
    listen,
  );

  action.addEventListener('click', play, listen);
  pauseButton.addEventListener('click', pause, listen);
  document.addEventListener('visibilitychange', () => document.hidden && pause(), listen);
  window.addEventListener('blur', pause, listen);

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      event.preventDefault();
      if (drag || event.button !== 0 || state !== 'playing') return;
      container.focus({ preventScroll: true });
      canvas.setPointerCapture(event.pointerId);
      const frame = canvas.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, steer: 0, throttle: 0 };
      stick.style.transform = `translate(${event.clientX - frame.left}px, ${event.clientY - frame.top}px)`;
      stick.style.setProperty('--x', '0px');
      stick.style.setProperty('--y', '0px');
      stick.hidden = false;
    },
    listen,
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      const length = Math.hypot(dx, dy);
      const scale = Math.min(1, 40 / (length || 1));
      stick.style.setProperty('--x', `${dx * scale}px`);
      stick.style.setProperty('--y', `${dy * scale}px`);
      // Ignore the small wobble of a tap.
      const live = length > 8;
      drag.steer = live ? (dx * scale) / 40 : 0;
      drag.throttle = live ? (-dy * scale) / 40 : 0;
    },
    listen,
  );
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(
      type,
      (event) => {
        if (event.pointerId !== drag?.id) return;
        drag = undefined;
        stick.hidden = true;
      },
      listen,
    );
  }

  boostButton.addEventListener(
    'pointerdown',
    (event) => {
      event.preventDefault();
      if (state !== 'playing') return;
      boostButton.setPointerCapture(event.pointerId);
      boostButton.setAttribute('data-held', '');
      held.add('boost');
    },
    listen,
  );
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    boostButton.addEventListener(
      type,
      () => {
        boostButton.removeAttribute('data-held');
        held.delete('boost');
      },
      listen,
    );
  }
  boostButton.addEventListener('contextmenu', (event) => event.preventDefault(), listen);

  canvas.addEventListener(
    'webglcontextlost',
    () => ctx.onExit('The rover lost its connection to the graphics card. Type rover to start again.'),
    listen,
  );

  /* ---------- Size ---------- */

  // Fill the terminal's output area, leaving room for the command line above and Exit below.
  const entry = container.parentElement;
  const output = container.closest<HTMLElement>('[data-terminal-output]');

  function resize(): void {
    const around = output && entry ? entry.offsetHeight - view.offsetHeight + 32 : 0;
    view.style.height = output ? `${Math.max(200, output.clientHeight - around)}px` : '24rem';
    if (output && entry) output.scrollTop = entry.offsetTop - 16;
    width = Math.max(1, view.clientWidth);
    height = Math.max(1, view.clientHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw(0);
  }

  /* ---------- Loop ---------- */

  newGame();
  const coarse = matchMedia('(any-pointer: coarse)').matches;
  showPanel(
    'Rover',
    `Find all ${finds.length} mementos before the battery dies. Solar cells recharge it, dust devils drain it.\n` +
      (coarse
        ? 'Drag to drive. Hold Boost for speed.'
        : 'Arrow keys to drive, space to boost. P pauses, Q quits.'),
    'Start',
  );

  let previous = 0;
  let owed = 0;
  renderer.setAnimationLoop((now: number) => {
    const dt = Math.min(0.1, previous ? (now - previous) / 1000 : 0);
    previous = now;
    if (state === 'paused') {
      draw(0);
      return;
    }
    if (state !== 'ready') {
      owed += dt;
      for (; owed >= STEP; owed -= STEP) tick(STEP);
    }
    if (toastLeft > 0) {
      toastLeft -= dt;
      if (toastLeft <= 0) toast.hidden = true;
    }
    if (state === 'won') {
      sinceWin += dt;
      // Leave time to watch the last one go.
      if (sinceWin > 2.6) finish();
    }
    draw(dt);
  });

  const observer = new ResizeObserver(resize);
  observer.observe(output ?? container);
  resize();

  return () => {
    observer.disconnect();
    renderer.setAnimationLoop(null);
    scene.traverse((object: Object3D) => {
      (object as Partial<Mesh>).geometry?.dispose();
      if (object instanceof InstancedMesh) object.dispose();
    });
    sun.dispose();
    palette.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };
}

let stop: (() => void) | undefined;

const rover: GameModule = {
  id: 'rover',
  title: 'Rover',

  mount(ctx) {
    stop?.();
    const run = new AbortController();
    let cleanUp: (() => void) | undefined;
    stop = () => {
      run.abort();
      cleanUp?.();
      ctx.container.classList.remove('rover');
      ctx.container.replaceChildren();
    };

    ctx.container.classList.add('rover');
    ctx.container.append(html('style', '', css));
    try {
      cleanUp = start(ctx, run.signal);
    } catch (error) {
      console.error(error);
      ctx.onExit('The rover needs WebGL, and it could not start in this browser.');
    }
  },

  destroy() {
    stop?.();
    stop = undefined;
  },
};

export default rover;
