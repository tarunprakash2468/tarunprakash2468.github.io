import {
  ConeGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  Shape,
  SphereGeometry,
  Vector2,
  type Material,
} from 'three';
import { add, bell, box, QUARTER, shell, tube } from './models';
import type { Palette } from './palette';

export interface Memento {
  name: string;
  root: Group;
  /** What it does once it is found. */
  exit: 'launch' | 'drive' | 'hop';
}

type Build = (group: Group, palette: Palette) => void;

/** A side view, drawn front (+z) to back and given a width. */
function profile(points: [z: number, y: number][], width: number): ExtrudeGeometry {
  const shape = new Shape(points.map(([z, y]) => new Vector2(z, y)));
  return new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false })
    .translate(0, 0, -width / 2)
    .rotateY(-QUARTER);
}

function wheel(group: Group, palette: Palette, x: number, z: number, radius: number): void {
  add(group, palette, tube(radius, radius, 0.26, 18), palette.dark, {
    at: [x, radius, z],
    turn: [0, 0, QUARTER],
    edges: 0,
  });
  add(group, palette, tube(radius * 0.58, radius * 0.58, 0.28, 8), palette.shade, {
    at: [x, radius, z],
    turn: [0, 0, QUARTER],
    edges: 0,
  });
}

/* ---------- Rockets ---------- */

const NOSE: [number, number][] = [[1, 0], [0.98, 0.5], [0.88, 1], [0.68, 1.5], [0.38, 1.9], [0, 2.1]];

/** A pointed or rounded cap. Radius and height scale the same outline. */
const cap = (radius: number, height: number) =>
  new LatheGeometry(NOSE.map(([r, y]) => new Vector2(r * radius, (y / 2.1) * height)), 20);

/** One Falcon first stage: tank, engines, folded legs, grid fins. */
function falconCore(group: Group, palette: Palette, x: number): void {
  const { paper, dark, shade } = palette;
  add(group, palette, tube(0.38, 0.38, 5, 20), paper, { at: [x, 3.1, 0] });
  add(group, palette, tube(0.39, 0.39, 0.45, 20), dark, { at: [x, 0.6, 0], edges: 0 });
  for (let i = 0; i < 9; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const r = i === 8 ? 0 : 0.26;
    add(group, palette, new ConeGeometry(0.09, 0.26, 8), dark, {
      at: [x + Math.cos(angle) * r, 0.3, Math.sin(angle) * r],
      edges: 0,
    });
  }
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    add(group, palette, box(0.2, 1.5, 0.1), dark, {
      at: [x + cos * 0.4, 1.3, sin * 0.4],
      turn: [0, QUARTER - angle, 0],
    });
    add(group, palette, box(0.3, 0.3, 0.05), shade, {
      at: [x + cos * 0.52, 5.35, sin * 0.52],
      turn: [0, -angle, 0],
    });
  }
}

function falconUpper(group: Group, palette: Palette): void {
  const { paper, dark } = palette;
  add(group, palette, tube(0.39, 0.39, 0.7, 20), dark, { at: [0, 5.95, 0], edges: 0 });
  add(group, palette, tube(0.38, 0.38, 1.1, 20), paper, { at: [0, 6.85, 0] });
  add(group, palette, tube(0.56, 0.38, 0.3, 20), paper, { at: [0, 7.55, 0], edges: 0 });
  add(group, palette, tube(0.56, 0.56, 0.9, 20), paper, { at: [0, 8.15, 0] });
  add(group, palette, cap(0.56, 1), paper, { at: [0, 8.6, 0], edges: 0 });
}

const falcon9: Build = (group, palette) => {
  falconCore(group, palette, 0);
  falconUpper(group, palette);
};

const falconHeavy: Build = (group, palette) => {
  for (const x of [-0.84, 0, 0.84]) falconCore(group, palette, x);
  falconUpper(group, palette);
  for (const x of [-0.84, 0.84]) {
    add(group, palette, cap(0.38, 1), palette.paper, { at: [x, 5.6, 0], edges: 0 });
    for (const y of [1.1, 5.2]) {
      add(group, palette, box(0.2, 0.12, 0.2), palette.dark, { at: [x / 2, y, 0], edges: 0 });
    }
  }
};

const starship: Build = (group, palette) => {
  const { shade, dark, paper } = palette;
  // Booster
  add(group, palette, tube(0.75, 0.75, 5.2, 24), shade, { at: [0, 3.1, 0] });
  for (const y of [1.8, 3.1, 4.4]) {
    add(group, palette, tube(0.755, 0.755, 0.04, 24), dark, { at: [0, y, 0], edges: 0 });
  }
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    add(group, palette, new ConeGeometry(0.13, 0.3, 8), dark, {
      at: [Math.cos(angle) * 0.56, 0.4, Math.sin(angle) * 0.56],
      edges: 0,
    });
  }
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + 0.5;
    add(group, palette, box(0.55, 0.42, 0.06), dark, {
      at: [Math.cos(angle) * 0.98, 5.3, Math.sin(angle) * 0.98],
      turn: [0, -angle, 0],
    });
  }
  add(group, palette, tube(0.7, 0.7, 0.3, 24), dark, { at: [0, 5.85, 0], edges: 0 });
  // Ship, with its heat shield on one side
  add(group, palette, tube(0.75, 0.75, 2.8, 24), shade, { at: [0, 7.4, 0] });
  add(group, palette, cap(0.75, 1.9), shade, { at: [0, 8.8, 0], edges: 0 });
  add(group, palette, tube(0.77, 0.77, 2.8, 14).scale(1, 1, 0.5), dark, {
    at: [0, 7.4, -0.41],
    edges: 0,
  });
  add(group, palette, cap(0.76, 1.8).scale(1, 1, 0.5), dark, { at: [0, 8.8, -0.4], edges: 0 });
  for (const side of [-1, 1]) {
    add(group, palette, profile([[0, 0], [0, 1.5], [0.75, 0.9], [0.75, 0]], 0.09), dark, {
      at: [side * 0.7, 6.05, -0.1],
      turn: [0, side * QUARTER, 0],
    });
    add(group, palette, profile([[0, 0], [0, 1.1], [0.5, 0.65], [0.5, 0]], 0.09), dark, {
      at: [side * 0.6, 8.9, -0.1],
      turn: [0, side * QUARTER, 0],
    });
  }
  add(group, palette, box(0.5, 0.12, 0.03), paper, { at: [0, 8.2, 0.75], edges: 0 });
};

/* ---------- Cars and the locomotive: they face +z ---------- */

const cybertruck: Build = (group, palette) => {
  const { shade, dark, paper, warm } = palette;
  add(
    group,
    palette,
    profile([[2.8, 0.55], [2.85, 1.05], [0.3, 2], [-2.75, 1.4], [-2.7, 0.6]], 1.9),
    shade,
    { edges: 1 },
  );
  // Side windows, then the windshield lying on the front slope
  add(group, palette, profile([[1.75, 1.36], [0.3, 1.88], [-1.2, 1.58], [-1.2, 1.4]], 1.93), dark, {
    edges: 0,
  });
  add(group, palette, profile([[2.05, 1.36], [0.42, 1.97], [0.42, 1.99], [2.05, 1.38]], 1.6), dark, {
    edges: 0,
  });
  add(group, palette, box(1.8, 0.05, 0.05), paper, { at: [0, 1.0, 2.86], edges: 0 });
  add(group, palette, box(1.8, 0.05, 0.05), warm, { at: [0, 1.32, -2.76], edges: 0 });
  for (const x of [-0.86, 0.86]) {
    for (const z of [-1.75, 1.8]) wheel(group, palette, x, z, 0.5);
  }
};

const modelY: Build = (group, palette) => {
  const { accent, dark, paper, warm } = palette;
  add(
    group,
    palette,
    profile(
      [
        [2.3, 0.4], [2.4, 0.65], [2.3, 0.9], [1.9, 1.05], [1.2, 1.17],
        [-2.1, 1.25], [-2.35, 1.15], [-2.4, 0.7], [-2.3, 0.4],
      ],
      1.85,
    ),
    accent,
    { edges: 40 },
  );
  // Glass cabin under a slim roof
  add(
    group,
    palette,
    profile([[1.25, 1.15], [0.35, 1.72], [-0.4, 1.8], [-1.3, 1.66], [-2.1, 1.24]], 1.55),
    dark,
    { edges: 0 },
  );
  add(
    group,
    palette,
    profile(
      [[0.4, 1.71], [-0.4, 1.8], [-1.3, 1.67], [-2.15, 1.25], [-2.15, 1.31], [-1.3, 1.73], [-0.4, 1.86], [0.4, 1.77]],
      1.5,
    ),
    accent,
    { edges: 0 },
  );
  for (const x of [-0.65, 0.65]) {
    add(group, palette, box(0.42, 0.09, 0.1), paper, { at: [x, 0.88, 2.3], edges: 0 });
    add(group, palette, box(0.42, 0.09, 0.08), warm, { at: [x, 1.05, -2.36], edges: 0 });
  }
  for (const x of [-0.85, 0.85]) {
    for (const z of [-1.4, 1.45]) wheel(group, palette, x, z, 0.42);
  }
};

/** Purdue's mascot, a Victorian locomotive. */
const boilermaker: Build = (group, palette) => {
  const { dark, gold, warm, shade } = palette;
  add(group, palette, box(1.3, 0.22, 5.2), gold, { at: [0, 0.85, -0.2] });
  // Boiler, with bands
  add(group, palette, tube(0.62, 0.62, 3, 20), dark, { at: [0, 1.6, 0.75], turn: [QUARTER, 0, 0], edges: 0 });
  for (const z of [-0.4, 0.5, 1.4, 2.2]) {
    add(group, palette, tube(0.645, 0.645, 0.09, 20), gold, { at: [0, 1.6, z], turn: [QUARTER, 0, 0], edges: 0 });
  }
  add(group, palette, tube(0.42, 0.42, 0.06, 20), gold, { at: [0, 1.6, 2.27], turn: [QUARTER, 0, 0] });
  // Stack, domes, lamp
  add(group, palette, tube(0.17, 0.2, 0.9, 14), dark, { at: [0, 2.5, 1.8], edges: 0 });
  add(group, palette, tube(0.36, 0.17, 0.4, 14), gold, { at: [0, 3.1, 1.8] });
  for (const z of [0.1, 0.95]) {
    add(group, palette, tube(0.24, 0.24, 0.3, 14), gold, { at: [0, 2.3, z], edges: 0 });
    add(group, palette, new SphereGeometry(0.24, 14, 8), gold, { at: [0, 2.45, z], edges: 0 });
  }
  add(group, palette, box(0.34, 0.36, 0.3), gold, { at: [0, 2.35, 2.25] });
  // Cab
  for (const x of [-0.62, 0.62]) {
    add(group, palette, box(0.08, 0.9, 1.4), dark, { at: [x, 1.4, -1.6] });
    for (const z of [-2.24, -0.96]) {
      add(group, palette, box(0.08, 0.8, 0.1), gold, { at: [x, 2.2, z], edges: 0 });
    }
  }
  add(group, palette, box(1.24, 1.2, 0.08), dark, { at: [0, 1.5, -0.92] });
  add(group, palette, box(1.65, 0.12, 1.75), gold, { at: [0, 2.65, -1.6] });
  // Cowcatcher
  add(group, palette, profile([[0, 0.12], [0.8, 0.12], [0, 0.8]], 1.2), warm, { at: [0, 0, 2.4], edges: 1 });
  for (const x of [-0.7, 0.7]) {
    for (const [z, r] of [[-1.7, 0.58], [-0.4, 0.58], [1.2, 0.36], [2, 0.36]] as const) {
      wheel(group, palette, x, z, r);
    }
    add(group, palette, box(0.08, 0.1, 1.7), shade, { at: [x * 1.24, 0.6, -1.05], edges: 0 });
  }
};

/* ---------- Smaller things ---------- */

/** An engine firing on its side, from propulsion test days at Purdue. */
const testStand: Build = (group, palette) => {
  const { shade, paper, accent, warm, dark } = palette;
  add(group, palette, box(3.6, 0.3, 2.2), shade, { at: [0, 0.15, 0] });
  for (const x of [-1.2, 0.2]) {
    add(group, palette, box(0.18, 1.6, 1.4), shade, { at: [x, 1.1, 0] });
  }
  add(group, palette, tube(0.45, 0.45, 1.7, 20), paper, { at: [-0.5, 1.5, 0], turn: [0, 0, QUARTER] });
  add(group, palette, bell(1.2, 0.2, 0.62, 24), accent, { at: [0.35, 1.5, 0], turn: [0, 0, QUARTER], edges: 60 });
  add(group, palette, box(0.5, 1.9, 1.7), dark, { at: [-1.6, 1.25, 0] });
  for (const z of [-0.7, 0.7]) {
    add(group, palette, tube(0.22, 0.22, 1.3, 14), warm, { at: [-0.5, 0.95, z * 1.1], edges: 60 });
    add(group, palette, new SphereGeometry(0.22, 14, 8), warm, { at: [-0.5, 1.6, z * 1.1], edges: 0 });
  }
};

/** One of the classroom devices from Nize. */
const tablet: Build = (group, palette) => {
  const { shade, paper, accent, dark, warm } = palette;
  const slab = new Group();
  slab.position.set(0, 0.3, 0);
  slab.rotation.x = -0.3;
  add(slab, palette, box(2.2, 3, 0.16), dark, { at: [0, 1.6, 0] });
  add(slab, palette, box(1.95, 2.6, 0.04), paper, { at: [0, 1.65, 0.08], edges: 0 });
  add(slab, palette, box(1.95, 0.36, 0.05), accent, { at: [0, 2.77, 0.085], edges: 0 });
  for (const [i, y] of [2.25, 1.85, 1.45, 1.05, 0.65].entries()) {
    add(slab, palette, box(0.2, 0.2, 0.05), i < 3 ? accent : shade, { at: [-0.7, y, 0.09], edges: 0 });
    add(slab, palette, box(1.05, 0.09, 0.05), i === 3 ? warm : shade, { at: [0.12, y, 0.09], edges: 0 });
  }
  group.add(slab);
  add(group, palette, box(2.4, 0.3, 1.5), shade, { at: [0, 0.15, -0.1] });
  add(group, palette, box(1, 1.8, 0.12), shade, { at: [0, 1, -0.9], turn: [0.35, 0, 0] });
};

/** A tracking dish and a telemetry trace, for Nominal. */
const console_: Build = (group, palette) => {
  const { shade, paper, dark, accent, warm } = palette;
  add(group, palette, tube(1.1, 1.3, 0.3, 8), shade, { at: [1.1, 0.15, -0.4] });
  add(group, palette, tube(0.22, 0.45, 1.7, 12), paper, { at: [1.1, 1.1, -0.4] });
  const dish = new Group();
  dish.position.set(1.1, 2.2, -0.4);
  dish.rotation.set(0.85, 0.3, 0);
  const bowl = Array.from({ length: 9 }, (_, i) => new Vector2((i / 8) * 1.4, (i / 8) ** 2 * 0.55));
  add(dish, palette, shell(bowl, 28), paper, { edges: 50 });
  add(dish, palette, tube(0.04, 0.04, 1.2, 6), dark, { at: [0, 0.7, 0], edges: 0 });
  add(dish, palette, tube(0.12, 0.16, 0.25, 12), warm, { at: [0, 1.3, 0] });
  group.add(dish);

  add(group, palette, box(0.16, 1.2, 0.16), shade, { at: [-1.4, 0.6, 0.4] });
  add(group, palette, box(2.5, 1.5, 0.14), dark, { at: [-1.4, 1.8, 0.4] });
  const trace = [0, 0.05, -0.04, 0.12, 0.45, 0.32, 0.38, 0.35, 0.37, 0.02, -0.3, -0.26, -0.28];
  const stride = 2.1 / (trace.length - 1);
  trace.slice(1).forEach((to, i) => {
    const from = trace[i] ?? 0;
    add(group, palette, box(Math.hypot(stride, to - from) + 0.03, 0.06, 0.03), i > 7 ? accent : warm, {
      at: [-2.45 + stride * (i + 0.5), 1.8 + (from + to) / 2, 0.49],
      turn: [0, 0, Math.atan2(to - from, stride)],
      edges: 0,
    });
  });
};

/** Everything there is to find. Add one here and the game picks it up, up to one per pad. */
const list: [name: string, exit: Memento['exit'], build: Build][] = [
  ['Falcon 9', 'launch', falcon9],
  ['Falcon Heavy', 'launch', falconHeavy],
  ['Starship', 'launch', starship],
  ['Cybertruck', 'drive', cybertruck],
  ['Model Y', 'drive', modelY],
  ['Boilermaker Special', 'drive', boilermaker],
  ['Engine test stand', 'hop', testStand],
  ['Nize tablet', 'hop', tablet],
  ['Nominal telemetry console', 'hop', console_],
];

export function buildMementos(palette: Palette): Memento[] {
  return list.map(([name, exit, build]) => {
    const root = new Group();
    build(root, palette);
    return { name, exit, root };
  });
}

/** Shows the exhaust while a rocket leaves. */
export function buildFlame(material: Material): Group {
  const flame = new Group();
  const cone = new ConeGeometry(0.5, 2.6, 14).rotateX(Math.PI).translate(0, -1.3, 0);
  flame.add(new Mesh(cone, material));
  flame.visible = false;
  return flame;
}
