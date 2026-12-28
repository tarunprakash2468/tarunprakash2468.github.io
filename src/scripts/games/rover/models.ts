import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  LatheGeometry,
  LineSegments,
  Mesh,
  RingGeometry,
  SphereGeometry,
  Vector2,
  type BufferGeometry,
  type Material,
} from 'three';
import type { Palette } from './palette';

interface Place {
  at?: [number, number, number];
  turn?: [number, number, number];
  /** Smallest angle, in degrees, that gets an ink line. 0 draws none. */
  edges?: number;
}

/** Adds a solid with inked edges, like a drawing on the page. */
function add(
  parent: Group,
  palette: Palette,
  geometry: BufferGeometry,
  material: Material,
  { at = [0, 0, 0], turn = [0, 0, 0], edges = 25 }: Place = {},
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (edges > 0) mesh.add(new LineSegments(new EdgesGeometry(geometry, edges), palette.edge));
  parent.add(mesh);
  return mesh;
}

const box = (x: number, y: number, z: number) => new BoxGeometry(x, y, z);
const tube = (top: number, bottom: number, height: number, sides = 16) =>
  new CylinderGeometry(top, bottom, height, sides);
const QUARTER = Math.PI / 2;

/* ---------- Rover ---------- */

export interface RoverModel {
  root: Group;
  /** Front to back on each side. `x` and `z` are the resting place under the body. */
  wheels: { mount: Group; spin: Group; x: number; z: number; steers: number }[];
  mast: Group;
}

export const WHEEL_RADIUS = 0.34;

export function buildRover(palette: Palette): RoverModel {
  const root = new Group();
  const { paper, shade, dark, accent, warm } = palette;

  add(root, palette, box(1.15, 0.4, 1.7), paper, { at: [0, 0.85, 0] });
  // Solar deck, with cell lines from the thin strips.
  add(root, palette, box(1.7, 0.06, 1.5), accent, { at: [0, 1.1, -0.2] });
  for (const x of [-0.43, 0, 0.43]) {
    add(root, palette, box(0.02, 0.07, 1.5), paper, { at: [x, 1.105, -0.2], edges: 0 });
  }
  add(root, palette, box(1.7, 0.07, 0.02), paper, { at: [0, 1.105, -0.2], edges: 0 });

  // Rocker arms
  for (const side of [-1, 1]) {
    add(root, palette, box(0.07, 0.09, 1.15), shade, { at: [side * 0.68, 0.66, 0.35], turn: [0.22, 0, 0] });
    add(root, palette, box(0.07, 0.09, 1.0), shade, { at: [side * 0.68, 0.62, -0.5], turn: [-0.2, 0, 0] });
  }

  // Camera mast
  const mast = new Group();
  mast.position.set(0.32, 1.05, 0.62);
  add(mast, palette, tube(0.045, 0.045, 0.75, 8), shade, { at: [0, 0.37, 0], edges: 0 });
  add(mast, palette, box(0.46, 0.2, 0.2), paper, { at: [0, 0.82, 0] });
  for (const x of [-0.12, 0.12]) {
    add(mast, palette, tube(0.06, 0.06, 0.06, 12), dark, { at: [x, 0.82, 0.12], turn: [QUARTER, 0, 0], edges: 0 });
  }
  root.add(mast);

  // Dish antenna and a small pennant
  const dish = Array.from({ length: 6 }, (_, i) => new Vector2((i / 5) * 0.32, (i / 5) ** 2 * 0.12));
  add(root, palette, shell(dish, 18), paper, { at: [-0.45, 1.42, -0.55], turn: [0.6, 0, 0.3], edges: 50 });
  add(root, palette, tube(0.025, 0.025, 0.3, 6), shade, { at: [-0.45, 1.25, -0.55], edges: 0 });
  add(root, palette, tube(0.015, 0.015, 1.1, 6), shade, { at: [0.7, 1.6, -0.85], edges: 0 });
  add(root, palette, box(0.02, 0.2, 0.34), warm, { at: [0.7, 2.04, -1.03], edges: 0 });

  const wheels: RoverModel['wheels'] = [];
  for (const x of [-0.84, 0.84]) {
    for (const [z, steers] of [[0.88, 1], [0, 0], [-0.88, -1]] as const) {
      const mount = new Group();
      const spin = new Group();
      add(spin, palette, tube(WHEEL_RADIUS, WHEEL_RADIUS, 0.26, 14), dark, { turn: [0, 0, QUARTER], edges: 0 });
      for (const face of [-0.135, 0.135]) {
        add(spin, palette, tube(0.2, 0.2, 0.02, 10), shade, { at: [face, 0, 0], turn: [0, 0, QUARTER], edges: 0 });
        add(spin, palette, box(0.03, 0.34, 0.05), dark, { at: [face * 1.04, 0, 0], edges: 0 });
      }
      mount.add(spin);
      mount.position.set(x, WHEEL_RADIUS, z);
      root.add(mount);
      wheels.push({ mount, spin, x, z, steers });
    }
  }

  return { root, wheels, mast };
}

/* ---------- Landmarks ---------- */

export interface Landmark {
  root: Group;
  /** Height of the name label above the ground. */
  top: number;
  radius: number;
  animate?: (seconds: number) => void;
}

type Builder = (group: Group, palette: Palette) => Omit<Landmark, 'root'>;

/** A thin bowl or bell: walk the outline out and back, so it has an inside and an outside. */
function shell(outline: Vector2[], sides: number): LatheGeometry {
  const inner = outline.map(({ x, y }) => new Vector2(Math.max(0, x - 0.04), y + 0.04));
  return new LatheGeometry([...inner, ...outline.reverse()], sides);
}

/** A bell nozzle that opens downward from its throat. */
const bell = (height: number, throat: number, exit: number, sides: number) =>
  shell(
    Array.from({ length: 11 }, (_, i) => {
      const t = 1 - i / 10;
      return new Vector2(throat + (exit - throat) * Math.sqrt(t), -t * height);
    }).reverse(),
    sides,
  );

/** A bell tower, and a small engine on a horizontal test stand. */
const purdue: Builder = (group, palette) => {
  const { paper, shade, dark, warm } = palette;
  add(group, palette, box(2, 0.3, 2), shade, { at: [0.6, 0.15, 0] });
  for (const x of [-0.6, 0.6]) {
    for (const z of [-0.6, 0.6]) {
      add(group, palette, box(0.36, 6, 0.36), warm, { at: [0.6 + x, 3.3, z] });
    }
  }
  for (const y of [2.2, 4.1]) add(group, palette, box(1.5, 0.14, 1.5), paper, { at: [0.6, y, 0] });
  add(group, palette, box(1.7, 1.3, 1.7), warm, { at: [0.6, 6.4, 0] });
  add(group, palette, tube(0.5, 0.5, 0.08, 24), paper, { at: [0.6, 6.4, 0.88], turn: [QUARTER, 0, 0] });
  add(group, palette, box(0.05, 0.36, 0.04), dark, { at: [0.6, 6.54, 0.95], edges: 0 });
  add(group, palette, box(0.26, 0.05, 0.04), dark, { at: [0.71, 6.4, 0.95], edges: 0 });
  add(group, palette, new ConeGeometry(1.25, 1.1, 4), paper, { at: [0.6, 7.6, 0], turn: [0, Math.PI / 4, 0] });
  add(group, palette, tube(0.32, 0.22, 0.6, 12), dark, { at: [0.6, 5.3, 0], edges: 0 });

  add(group, palette, box(1.7, 0.7, 0.7), shade, { at: [-2, 0.35, 1.1] });
  add(group, palette, tube(0.24, 0.24, 0.9, 16), paper, { at: [-1.9, 1, 1.1], turn: [0, 0, QUARTER] });
  add(group, palette, bell(0.6, 0.12, 0.36, 18), palette.accent, {
    at: [-2.35, 1, 1.1],
    turn: [0, 0, -QUARTER],
    edges: 60,
  });
  return { top: 8.9, radius: 2.4 };
};

/** A motor on a dyno fixture beside an engine bell in its stand. */
const internships: Builder = (group, palette) => {
  const { paper, shade, dark, accent, warm } = palette;
  // Engine
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      add(group, palette, box(0.14, 3.7, 0.14), shade, { at: [1 + x, 1.85, z] });
    }
  }
  add(group, palette, box(2.3, 0.16, 2.3), shade, { at: [1, 3.7, 0] });
  add(group, palette, tube(0.42, 0.42, 0.7, 18), paper, { at: [1, 3.25, 0] });
  add(group, palette, tube(0.42, 0.24, 0.35, 18), paper, { at: [1, 2.73, 0] });
  add(group, palette, bell(1.9, 0.24, 0.95, 24), accent, { at: [1, 2.6, 0], edges: 60 });
  add(group, palette, tube(0.12, 0.12, 1.1, 10), warm, { at: [1.55, 3.1, 0.1], edges: 60 });

  // Dyno
  add(group, palette, box(2.3, 0.3, 1.5), shade, { at: [-1.9, 0.15, 0.6] });
  add(group, palette, tube(0.55, 0.55, 0.9, 20), paper, { at: [-2.35, 0.95, 0.6], turn: [0, 0, QUARTER] });
  for (const x of [-2.6, -2.35, -2.1]) {
    add(group, palette, tube(0.6, 0.6, 0.06, 20), warm, { at: [x, 0.95, 0.6], turn: [0, 0, QUARTER], edges: 0 });
  }
  add(group, palette, tube(0.1, 0.1, 0.7, 10), dark, { at: [-1.6, 0.95, 0.6], turn: [0, 0, QUARTER], edges: 0 });
  add(group, palette, box(0.5, 1.2, 1), accent, { at: [-1.1, 0.85, 0.6] });
  return { top: 4.8, radius: 2.7 };
};

/** Rows of classroom devices around a server. */
const nize: Builder = (group, palette) => {
  const { paper, shade, accent, warm } = palette;
  add(group, palette, box(5.4, 0.2, 3.6), shade, { at: [0, 0.1, 0] });
  add(group, palette, box(1.1, 2.6, 0.9), paper, { at: [0, 1.5, -1.1] });
  for (const y of [0.8, 1.3, 1.8, 2.3]) {
    add(group, palette, box(0.86, 0.26, 0.06), shade, { at: [0, y, -0.64] });
    add(group, palette, box(0.1, 0.1, 0.06), warm, { at: [0.3, y, -0.6], edges: 0 });
  }
  const tilt = -0.28;
  for (const [z, columns] of [[-0.9, [-2, -1.15, 1.15, 2]], [0.75, [-1.8, -0.9, 0, 0.9, 1.8]]] as const) {
    for (const x of columns) {
      add(group, palette, box(0.66, 0.92, 0.07), paper, { at: [x, 0.75, z], turn: [tilt, 0, 0] });
      add(group, palette, box(0.54, 0.74, 0.03), accent, { at: [x, 0.765, z + 0.045], turn: [tilt, 0, 0], edges: 0 });
      add(group, palette, box(0.4, 0.12, 0.3), shade, { at: [x, 0.26, z] });
    }
  }
  return { top: 3.8, radius: 2.8 };
};

/** A launch vehicle on its pad with a service tower. */
const spaceForce: Builder = (group, palette) => {
  const { paper, shade, dark, accent, warm } = palette;
  add(group, palette, tube(2.6, 2.8, 0.3, 8), shade, { at: [0, 0.15, 0] });
  const x = 0.5;
  add(group, palette, tube(0.52, 0.52, 5.2, 20), paper, { at: [x, 3.4, 0] });
  add(group, palette, tube(0.53, 0.53, 0.3, 20), dark, { at: [x, 4.7, 0], edges: 0 });
  add(group, palette, tube(0.53, 0.53, 0.12, 20), warm, { at: [x, 1.6, 0], edges: 0 });
  // Payload fairing
  const fairing = [[0.52, 0], [0.7, 0.25], [0.7, 1.3], [0.58, 1.8], [0.34, 2.2], [0, 2.45]].map(
    ([r = 0, y = 0]) => new Vector2(r, y),
  );
  add(group, palette, new LatheGeometry(fairing, 20), accent, { at: [x, 6, 0], edges: 50 });
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2 + 0.5;
    add(group, palette, new ConeGeometry(0.24, 0.55, 12), dark, {
      at: [x + Math.cos(angle) * 0.26, 0.62, Math.sin(angle) * 0.26],
      edges: 0,
    });
  }
  // Tower
  for (const dx of [-0.35, 0.35]) {
    for (const dz of [-0.35, 0.35]) {
      add(group, palette, box(0.1, 7, 0.1), shade, { at: [-1.5 + dx, 3.7, dz] });
    }
  }
  for (let y = 1.2; y < 7.4; y += 1.2) {
    add(group, palette, box(0.8, 0.08, 0.8), shade, { at: [-1.5, y, 0] });
  }
  for (const y of [3.6, 6]) add(group, palette, box(1.4, 0.12, 0.3), warm, { at: [-0.6, y, 0] });
  return { top: 9.3, radius: 2.6 };
};

/** A tracking dish and a console showing a telemetry trace. */
const nominal: Builder = (group, palette) => {
  const { paper, shade, dark, accent, warm } = palette;
  add(group, palette, tube(1.5, 1.7, 0.3, 8), shade, { at: [0.9, 0.15, -0.3] });
  add(group, palette, tube(0.3, 0.6, 2.2, 12), paper, { at: [0.9, 1.4, -0.3] });
  const head = new Group();
  head.position.set(0.9, 2.8, -0.3);
  const tilted = new Group();
  tilted.rotation.x = 0.85;
  const bowl = Array.from({ length: 9 }, (_, i) => new Vector2((i / 8) * 1.8, (i / 8) ** 2 * 0.7));
  add(tilted, palette, shell(bowl, 28), paper, { edges: 50 });
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const strut = add(tilted, palette, tube(0.03, 0.03, 1.75, 6), dark, {
      at: [Math.cos(angle) * 0.62, 1.05, Math.sin(angle) * 0.62],
      edges: 0,
    });
    strut.rotation.set(0, -angle, 0.78);
  }
  add(tilted, palette, tube(0.14, 0.2, 0.3, 12), warm, { at: [0, 1.65, 0] });
  add(tilted, palette, box(0.7, 0.4, 0.7), shade, { at: [0, -0.12, 0] });
  head.add(tilted);
  group.add(head);

  // Console
  add(group, palette, box(0.16, 1.5, 0.16), shade, { at: [-1.9, 0.75, 0.6] });
  add(group, palette, box(2.3, 1.4, 0.14), dark, { at: [-1.9, 1.9, 0.6], turn: [-0.12, 0, 0] });
  const trace = [0, 0.05, -0.04, 0.12, 0.42, 0.3, 0.36, 0.33, 0.35, 0.02, -0.3, -0.26, -0.28];
  trace.slice(1).forEach((to, i) => {
    const from = trace[i] ?? 0;
    const step = 2 / (trace.length - 1);
    add(group, palette, box(Math.hypot(step, to - from) + 0.03, 0.05, 0.03), i > 7 ? accent : warm, {
      at: [-2.9 + step * (i + 0.5), 1.9 + (from + to) / 2, 0.7 - ((from + to) / 2) * 0.12],
      turn: [0, 0, Math.atan2(to - from, step)],
      edges: 0,
    });
  });
  return {
    top: 5.6,
    radius: 2.6,
    animate: (seconds) => (head.rotation.y = Math.sin(seconds * 0.25) * 0.9),
  };
};

/** A plain survey marker, for a stop that has no model of its own yet. */
const marker: Builder = (group, palette) => {
  add(group, palette, box(1.4, 0.3, 1.4), palette.shade, { at: [0, 0.15, 0] });
  add(group, palette, new ConeGeometry(0.6, 4, 4), palette.paper, { at: [0, 2.3, 0] });
  add(group, palette, new SphereGeometry(0.2, 12, 8), palette.warm, { at: [0, 4.4, 0], edges: 0 });
  return { top: 5.4, radius: 1.1 };
};

const builders: Record<string, Builder> = {
  purdue,
  internships,
  nize,
  'space-force': spaceForce,
  nominal,
};

export function buildLandmark(id: string, palette: Palette): Landmark {
  const root = new Group();
  return { root, ...(builders[id] ?? marker)(root, palette) };
}

/** The ring on the ground that shows where to park. */
export function buildParkingRing(palette: Palette): Mesh {
  const ring = new Mesh(new RingGeometry(2.1, 2.3, 48, 1).rotateX(-QUARTER), palette.warm);
  ring.receiveShadow = true;
  return ring;
}
