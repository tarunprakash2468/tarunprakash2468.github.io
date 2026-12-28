import {
  AmbientLight,
  DirectionalLight,
  Fog,
  InstancedMesh,
  Matrix4,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderer,
  type Mesh,
} from 'three';
import type { RoverStop } from '../../data/rover';
import type { GameContext, GameModule } from './types';
import { buildLandmark, buildParkingRing, buildRover, WHEEL_RADIUS } from './rover/models';
import { Palette } from './rover/palette';
import css from './rover/rover.css?inline';
import { Terrain, WORLD_RADIUS } from './rover/terrain';

const STEP = 1 / 60;
const TOP_SPEED = 9;
const REVERSE_SPEED = 4;
const ACCELERATION = 9;
const BRAKING = 14;
const TURN_RATE = 1.9;
const ROVER_RADIUS = 1.2;
/** Notes open inside this distance of a parking spot and close a little further out. */
const ARRIVE = 5;
const LEAVE = 8;
const TRACK_COUNT = 360;
const NARROW = 480;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** Frame-rate independent easing toward a target. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const KEYS: Record<string, 'forward' | 'back' | 'left' | 'right'> = {
  ArrowUp: 'forward',
  KeyW: 'forward',
  ArrowDown: 'back',
  KeyS: 'back',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(className: string, text = ''): HTMLButtonElement {
  const node = html('button', className, text);
  node.type = 'button';
  return node;
}

async function loadStops(signal: AbortSignal): Promise<RoverStop[]> {
  const response = await fetch('/rover.json', { signal });
  if (!response.ok) throw new Error(`rover.json returned ${response.status}`);
  return response.json() as Promise<RoverStop[]>;
}

/** The notes for one stop. */
function describe({ entries }: RoverStop): HTMLElement[] {
  return entries.map(({ org, role, dates, location, note, highlight }) => {
    const section = html('section');
    section.append(html('h3', '', org), html('p', '', role));
    const facts = html('p', 'rover-facts');
    facts.append(html('span', 'nowrap', `${dates} ·`), ' ', html('span', 'nowrap', location));
    section.append(facts);
    if (note) section.append(html('p', 'rover-facts', note));
    if (highlight) section.append(html('p', 'rover-highlight', highlight));
    return section;
  });
}

function start(ctx: GameContext, data: RoverStop[], signal: AbortSignal): () => void {
  const { container, reducedMotion } = ctx;

  /* ---------- Scene ---------- */

  // Throws when WebGL is unavailable, so create it before anything else.
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const canvas = renderer.domElement;

  const palette = new Palette(container);
  const terrain = new Terrain(palette, data.length);
  const scene = new Scene();
  const fog = new Fog(0, 32, 92);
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

  const labels = html('div', 'rover-labels');
  labels.setAttribute('aria-hidden', 'true');

  const stops = terrain.sites.flatMap((site, i) => {
    const info = data[i];
    if (!info) return [];
    const { x, z, heading } = site.landmark;
    const landmark = buildLandmark(info.id, palette);
    landmark.root.position.set(x, terrain.height(x, z), z);
    landmark.root.rotation.y = heading;
    terrain.obstacles.push({ x, z, radius: landmark.radius });

    const ring = buildParkingRing(palette);
    const points = ring.geometry.getAttribute('position');
    for (let p = 0; p < points.count; p++) {
      const px = points.getX(p) + site.x;
      const pz = points.getZ(p) + site.z;
      points.setXYZ(p, px, terrain.height(px, pz) + 0.06, pz);
    }
    ring.geometry.computeBoundingSphere();
    scene.add(landmark.root, ring);

    const label = html('span', 'rover-label', info.title);
    labels.append(label);
    return [{ info, site, landmark, ring, label, visited: false }];
  });
  type Stop = (typeof stops)[number];

  const model = buildRover(palette);
  scene.add(model.root);

  const tracks = new InstancedMesh(
    new PlaneGeometry(0.24, 0.16).rotateX(-Math.PI / 2),
    palette.track,
    TRACK_COUNT,
  );
  tracks.frustumCulled = false;
  const nowhere = new Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < TRACK_COUNT; i++) tracks.setMatrixAt(i, nowhere);
  scene.add(tracks);

  const camera = new PerspectiveCamera(48, 1, 0.1, 200);

  /* ---------- Page elements ---------- */

  const nav = html('div', 'rover-stops');
  nav.setAttribute('role', 'group');
  nav.setAttribute('aria-label', 'Drive to a stop');
  const pips = stops.map((stop, i) => {
    const pip = button('', String(i + 1));
    pip.title = stop.info.title;
    pip.setAttribute('aria-label', `Drive to stop ${i + 1}, ${stop.info.title}`);
    pip.addEventListener('click', () => driveTo(stop));
    nav.append(pip);
    return pip;
  });

  const foot = html('div', 'rover-foot');
  const coarse = matchMedia('(pointer: coarse)').matches;
  const hint = html('p', 'rover-hint', coarse ? 'Drag to drive' : 'Arrow keys, WASD, or drag to drive');
  const next = button('rover-next');
  next.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1l4.5 11L7 9.5 2.5 12z" fill="currentColor"/></svg>';
  const arrow = next.firstElementChild as SVGElement;
  const nextText = html('span');
  next.append(nextText);
  next.addEventListener('click', () => {
    const stop = nextStop();
    if (stop) driveTo(stop);
  });
  foot.append(hint, next);

  const panel = html('div', 'rover-panel');
  panel.setAttribute('aria-live', 'polite');

  const stick = html('div', 'rover-stick');
  stick.hidden = true;

  canvas.setAttribute('role', 'img');
  canvas.setAttribute(
    'aria-label',
    `A relief map with ${stops.length} career stops. Press 1 to ${stops.length} to drive to one.`,
  );
  // The notes come right after the controls that open them.
  container.append(canvas, labels, nav, panel, foot, stick);

  /* ---------- State ---------- */

  const origin = terrain.path[0] ?? new Vector3();
  const ahead = terrain.path[2] ?? new Vector3(0, 0, 1);
  const rover = {
    x: origin.x,
    z: origin.z,
    heading: Math.atan2(ahead.x - origin.x, ahead.z - origin.z),
    speed: 0,
    steer: 0,
  };
  const held = new Set<string>();
  let drag: { id: number; x: number; y: number; steer: number; throttle: number } | undefined;
  let autopilot: { stop: Stop; index: number; stalled: number } | undefined;
  let here: Stop | undefined;
  let finished = false;

  const nextStop = () => stops.find(({ visited }) => !visited);

  function driveTo(stop: Stop): void {
    hint.hidden = true;
    if (stop === here) return;
    if (reducedMotion) {
      placeAt(stop.site.index);
      return;
    }
    const index = terrain.nearestPathIndex(rover.x, rover.z);
    autopilot = { stop, index, stalled: 0 };
  }

  /** Puts the rover straight onto the route, facing along it. */
  function placeAt(index: number): void {
    const last = terrain.path.length - 1;
    const point = terrain.path[index];
    const from = terrain.path[Math.min(index, last - 1)];
    const to = terrain.path[Math.min(index + 1, last)];
    if (!point || !from || !to) return;
    Object.assign(rover, {
      x: point.x,
      z: point.z,
      heading: Math.atan2(to.x - from.x, to.z - from.z),
      speed: 0,
      steer: 0,
    });
    snapCamera = true;
  }

  /** Steering and throttle from -1 to 1. Positive steer turns right. */
  function readInput(dt: number): { steer: number; throttle: number } {
    if (drag) return drag;
    const throttle = Number(held.has('forward')) - Number(held.has('back'));
    const steer = Number(held.has('right')) - Number(held.has('left'));
    if (throttle || steer) return { steer, throttle };
    if (!autopilot) return { steer: 0, throttle: 0 };

    const { path } = terrain;
    const { site } = autopilot.stop;
    const direction = Math.sign(site.index - autopilot.index);
    let target = path[autopilot.index];
    while (
      direction &&
      autopilot.index !== site.index &&
      target &&
      Math.hypot(target.x - rover.x, target.z - rover.z) < 4
    ) {
      autopilot.index += direction;
      target = path[autopilot.index];
    }
    const left = Math.hypot(site.x - rover.x, site.z - rover.z);
    if (!target || (autopilot.index === site.index && left < 1.4)) {
      autopilot = undefined;
      return { steer: 0, throttle: 0 };
    }
    // Something is in the way. Go back to the route instead of pushing against it.
    autopilot.stalled = Math.abs(rover.speed) < 0.6 ? autopilot.stalled + dt : 0;
    if (autopilot.stalled > 2.5) {
      placeAt(autopilot.index);
      autopilot.stalled = 0;
    }
    const off = wrapAngle(Math.atan2(target.x - rover.x, target.z - rover.z) - rover.heading);
    const wanted = Math.min(TOP_SPEED, 1.2 + left * 1.1) * clamp(1.25 - Math.abs(off), 0.15, 1);
    return { steer: clamp(-off * 2.5, -1, 1), throttle: clamp((wanted - rover.speed) * 0.8, -1, 1) };
  }

  /* ---------- Driving ---------- */

  function drive(dt: number): void {
    const { steer, throttle } = readInput(dt);
    const goal = throttle * (throttle > 0 ? TOP_SPEED : REVERSE_SPEED);
    const slowing = throttle === 0 || Math.sign(goal) !== Math.sign(rover.speed || goal);
    const change = (slowing ? BRAKING : ACCELERATION) * dt;
    rover.speed += clamp(goal - rover.speed, -change, change);

    rover.steer += (steer - rover.steer) * ease(9, dt);
    // Turns on the spot slowly, turns best at a moderate speed, and mirrors in reverse.
    const grip = 0.4 + 0.6 * Math.min(1, Math.abs(rover.speed) / 3);
    const reverse = rover.speed < -0.2 ? -1 : 1;
    rover.heading = wrapAngle(rover.heading - rover.steer * TURN_RATE * grip * reverse * dt);

    const beforeX = rover.x;
    const beforeZ = rover.z;
    rover.x += Math.sin(rover.heading) * rover.speed * dt;
    rover.z += Math.cos(rover.heading) * rover.speed * dt;

    for (const { x, z, radius } of terrain.obstacles) {
      const dx = rover.x - x;
      const dz = rover.z - z;
      const gap = Math.hypot(dx, dz) || 1e-3;
      const least = radius + ROVER_RADIUS;
      if (gap >= least) continue;
      rover.x = x + (dx / gap) * least;
      rover.z = z + (dz / gap) * least;
    }
    const reach = Math.hypot(rover.x, rover.z);
    if (reach > WORLD_RADIUS) {
      rover.x *= WORLD_RADIUS / reach;
      rover.z *= WORLD_RADIUS / reach;
    }

    // Keep only the speed the rover really had, so a wall stops it.
    const moved =
      ((rover.x - beforeX) * Math.sin(rover.heading) + (rover.z - beforeZ) * Math.cos(rover.heading)) / dt;
    if (Math.abs(moved) < Math.abs(rover.speed)) rover.speed = moved;

    layTracks(Math.hypot(rover.x - beforeX, rover.z - beforeZ));
  }

  let trackIndex = 0;
  let sinceTrack = 0;
  function layTracks(distance: number): void {
    sinceTrack += distance;
    if (sinceTrack < 0.32) return;
    sinceTrack = 0;
    for (const side of [-0.84, 0.84]) {
      const x = rover.x + Math.cos(rover.heading) * side - Math.sin(rover.heading) * 0.9;
      const z = rover.z - Math.sin(rover.heading) * side - Math.cos(rover.heading) * 0.9;
      tracks.setMatrixAt(trackIndex, terrain.decal(x, z, rover.heading, 0.03));
      trackIndex = (trackIndex + 1) % TRACK_COUNT;
    }
    tracks.instanceMatrix.needsUpdate = true;
  }

  /* ---------- Stops ---------- */

  function checkStops(): void {
    const distance = (stop: Stop) => Math.hypot(stop.site.x - rover.x, stop.site.z - rover.z);
    if (here && distance(here) > LEAVE) {
      here = undefined;
      panel.replaceChildren();
    }
    if (here) return;
    here = stops.find((stop) => distance(stop) < ARRIVE);
    if (!here) return;

    if (!here.visited) {
      here.visited = true;
      here.ring.material = palette.accent;
      const index = stops.indexOf(here);
      pips[index]?.setAttribute('data-visited', '');
      pips[index]?.setAttribute(
        'aria-label',
        `Drive to stop ${index + 1}, ${here.info.title}, visited`,
      );
    }
    panel.replaceChildren(...describe(here.info));
    panel.scrollTop = 0;
    // Lets the keyboard scroll the notes when they are taller than the panel.
    if (panel.scrollHeight > panel.clientHeight + 1) panel.tabIndex = 0;
    else panel.removeAttribute('tabindex');

    if (!nextStop() && !finished) {
      finished = true;
      const done = html('section');
      const more = html('a', '', 'Experience page');
      more.href = '/experience/';
      const text = html('p', '', `That was all ${stops.length} stops. The details are on the `);
      text.append(more, '.');
      done.append(text);
      panel.append(done);
      // Keep keyboard focus in the game when the button it was on goes away.
      if (next.contains(document.activeElement)) container.focus({ preventScroll: true });
      next.hidden = true;
    }
  }

  /* ---------- Drawing ---------- */

  const up = new Vector3();
  const forward = new Vector3();
  const side = new Vector3();
  const basis = new Matrix4();
  const attitude = new Quaternion();
  const point = new Vector3();

  function poseRover(dt: number, snap: boolean): void {
    terrain.normal(rover.x, rover.z, up);
    forward.set(Math.sin(rover.heading), 0, Math.cos(rover.heading));
    forward.addScaledVector(up, -forward.dot(up)).normalize();
    side.crossVectors(up, forward);
    attitude.setFromRotationMatrix(basis.makeBasis(side, up, forward));
    const { root, wheels, mast } = model;
    root.position.set(rover.x, terrain.height(rover.x, rover.z), rover.z);
    if (snap) root.quaternion.copy(attitude);
    else root.quaternion.slerp(attitude, ease(12, dt));
    root.updateMatrixWorld();

    // Each wheel follows the ground on its own, as on a rocker-bogie suspension.
    for (const { mount, spin, x, z, steers } of wheels) {
      point.set(x, 0, z).applyMatrix4(root.matrixWorld);
      const rise = terrain.height(point.x, point.z) - point.y;
      mount.position.y = WHEEL_RADIUS + clamp(rise, -0.22, 0.28);
      mount.rotation.y = -rover.steer * steers * 0.45;
      spin.rotation.x += (rover.speed * dt) / WHEEL_RADIUS;
    }

    // The mast looks at the landmark while the rover is parked.
    let look = 0;
    if (here) {
      const { x, z } = here.site.landmark;
      look = clamp(wrapAngle(Math.atan2(x - rover.x, z - rover.z) - rover.heading), -1.6, 1.6);
    }
    mast.rotation.y += (look - mast.rotation.y) * (snap ? 1 : ease(4, dt));
  }

  let width = 1;
  let height = 1;
  let snapCamera = true;
  let shift = 0;
  let cameraHeading = rover.heading;
  const eye = new Vector3();
  const focus = new Vector3();
  const target = new Vector3();

  function placeCamera(dt: number): void {
    const amount = snapCamera ? 1 : ease(3.2, dt);
    cameraHeading = wrapAngle(cameraHeading + wrapAngle(rover.heading - cameraHeading) * amount);
    const narrow = width < NARROW;
    const back = (narrow ? 11.5 : 9.5) + shift * 2;
    const lookX = Math.sin(cameraHeading);
    const lookZ = Math.cos(cameraHeading);
    const ground = terrain.height(rover.x, rover.z);
    eye.set(rover.x - lookX * back, 0, rover.z - lookZ * back);
    eye.y = Math.max(ground + 5 + shift, terrain.height(eye.x, eye.z) + 1.6);
    focus.set(rover.x + lookX * 4, ground + 1.6, rover.z + lookZ * 4);

    const follow = snapCamera ? 1 : ease(9, dt);
    camera.position.lerp(eye, follow);
    if (snapCamera) target.copy(focus);
    else target.lerp(focus, follow);
    camera.lookAt(target);

    // Slide the view over so the notes don't cover the rover or the landmark.
    shift += ((here ? 1 : 0) - shift) * (snapCamera ? 1 : ease(4, dt));
    camera.setViewOffset(
      width,
      height,
      narrow ? 0 : width * 0.2 * shift,
      narrow ? -height * 0.2 * shift : 0,
      width,
      height,
    );
    snapCamera = false;

    sun.target.position.set(rover.x + lookX * 12, ground, rover.z + lookZ * 12);
    sun.position.copy(sun.target.position).add(sunOffset);
  }

  function placeLabels(): void {
    const upcoming = nextStop();
    for (const stop of stops) {
      const { label, landmark } = stop;
      point.copy(landmark.root.position);
      const away = Math.hypot(point.x - rover.x, point.z - rover.z);
      point.y += landmark.top;
      point.project(camera);
      const near = away < 45 || stop === upcoming;
      const x = (point.x * 0.5 + 0.5) * width;
      const y = (0.5 - point.y * 0.5) * height;
      // Open notes cover the right side of a wide game and the top of a narrow one.
      const covered = here && (width < NARROW || x > width * 0.4);
      label.hidden =
        !near || stop === here || Boolean(covered) || point.z > 1 || x < 0 || x > width || y > height * 0.8;
      if (label.hidden) continue;
      // Clear of the row of stop buttons.
      const top = Math.max(y, 72);
      label.style.transform = `translate(${x.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, -100%)`;
    }

    if (upcoming) {
      const { x, z } = upcoming.site;
      const bearing = wrapAngle(Math.atan2(x - rover.x, z - rover.z) - cameraHeading);
      arrow.style.transform = `rotate(${(-bearing).toFixed(3)}rad)`;
      const text = `Next: ${upcoming.info.title}`;
      if (nextText.textContent !== text) nextText.textContent = text;
    }
  }

  /* ---------- Input ---------- */

  const listen = { signal };

  container.addEventListener(
    'keydown',
    (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const inPanel = panel.contains(event.target as Node);
      const control = KEYS[event.code];
      if (control && !(inPanel && event.code.startsWith('Arrow'))) {
        event.preventDefault();
        held.add(control);
        autopilot = undefined;
        hint.hidden = true;
        return;
      }
      const stop = /^[1-9]$/.test(event.key) ? stops[Number(event.key) - 1] : undefined;
      if (stop && !event.repeat) {
        event.preventDefault();
        driveTo(stop);
      }
    },
    listen,
  );
  // Released keys count wherever focus has gone, or the rover would keep driving.
  window.addEventListener(
    'keyup',
    (event) => {
      // macOS sends no keyup for a key released while Command is down.
      if (event.key === 'Meta') held.clear();
      const control = KEYS[event.code];
      if (control) held.delete(control);
    },
    listen,
  );
  const letGo = () => {
    held.clear();
    drag = undefined;
    stick.hidden = true;
  };
  window.addEventListener('blur', letGo, listen);

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (drag || event.button !== 0) return;
      event.preventDefault();
      container.focus({ preventScroll: true });
      canvas.setPointerCapture(event.pointerId);
      const box = container.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, steer: 0, throttle: 0 };
      stick.style.transform = `translate(${event.clientX - box.left}px, ${event.clientY - box.top}px)`;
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
      if (live) {
        autopilot = undefined;
        hint.hidden = true;
      }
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
    if (output && entry) {
      const around = entry.offsetHeight - container.offsetHeight + 32;
      container.style.height = `${Math.max(240, output.clientHeight - around)}px`;
      output.scrollTop = entry.offsetTop - 16;
    } else {
      container.style.height = '24rem';
    }
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    container.toggleAttribute('data-narrow', width < NARROW);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = width < NARROW ? 58 : 48;
    camera.updateProjectionMatrix();
    draw(0);
  }

  /* ---------- Loop ---------- */

  let theme = ctx.getTheme();
  let clock = 0;

  function draw(dt: number): void {
    if (theme !== ctx.getTheme()) {
      theme = ctx.getTheme();
      palette.refresh();
    }
    fog.color.copy(palette.sky);
    const snap = snapCamera;
    poseRover(dt, snap);
    placeCamera(dt);
    if (!reducedMotion) for (const { landmark } of stops) landmark.animate?.(clock);
    renderer.render(scene, camera);
    placeLabels();
  }

  let previous = 0;
  let owed = 0;
  renderer.setAnimationLoop((now: number) => {
    const dt = Math.min(0.1, previous ? (now - previous) / 1000 : 0);
    previous = now;
    clock += dt;
    owed += dt;
    for (; owed >= STEP; owed -= STEP) drive(STEP);
    checkStops();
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

let stopGame: (() => void) | undefined;

const rover: GameModule = {
  id: 'rover',
  title: 'Rover',

  async mount(ctx) {
    // Belongs to this run only, so a run that was closed while loading can't start late.
    const run = new AbortController();
    let cleanUp: (() => void) | undefined;
    stopGame = () => {
      run.abort();
      cleanUp?.();
      ctx.container.replaceChildren();
    };

    const style = html('style', '', css);
    const loading = html('p', 'rover-loading', 'Loading the terrain.');
    ctx.container.classList.add('rover');
    ctx.container.append(style, loading);

    let stops: RoverStop[];
    try {
      stops = await loadStops(run.signal);
    } catch {
      if (!run.signal.aborted) {
        ctx.onExit('The rover could not load its stops. Check your connection and try again.');
      }
      return;
    }
    if (run.signal.aborted) return;

    try {
      cleanUp = start(ctx, stops, run.signal);
      loading.remove();
    } catch (error) {
      console.error(error);
      ctx.onExit('The rover needs WebGL, and it could not start in this browser.');
    }
  },

  destroy() {
    stopGame?.();
    stopGame = undefined;
  },
};

export default rover;
