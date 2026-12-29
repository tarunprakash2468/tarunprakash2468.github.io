import {
  BoxGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  LatheGeometry,
  LineSegments,
  Mesh,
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
export function add(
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

export const box = (x: number, y: number, z: number) => new BoxGeometry(x, y, z);
export const tube = (top: number, bottom: number, height: number, sides = 16) =>
  new CylinderGeometry(top, bottom, height, sides);
export const QUARTER = Math.PI / 2;

/** A thin bowl or bell: walk the outline out and back, so it has an inside and an outside. */
export function shell(outline: Vector2[], sides: number): LatheGeometry {
  const inner = outline.map(({ x, y }) => new Vector2(Math.max(0, x - 0.04), y + 0.04));
  return new LatheGeometry([...inner, ...outline.reverse()], sides);
}

/** A bell nozzle that opens downward from its throat. */
export const bell = (height: number, throat: number, exit: number, sides: number) =>
  shell(
    Array.from({ length: 11 }, (_, i) => {
      const t = 1 - i / 10;
      return new Vector2(throat + (exit - throat) * Math.sqrt(t), -t * height);
    }).reverse(),
    sides,
  );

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
