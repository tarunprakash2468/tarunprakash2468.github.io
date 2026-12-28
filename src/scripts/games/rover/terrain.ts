import {
  BufferAttribute,
  CatmullRomCurve3,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  Object3D,
  PlaneGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import type { Palette } from './palette';

const SIZE = 170;
const SEGMENTS = 240;
const CELL = SIZE / SEGMENTS;
/** The drivable area ends where the outer rim rises. */
export const WORLD_RADIUS = 62;
const PAD_HEIGHT = 0.25;
const CONTOUR_INTERVAL = 0.5;
const SAMPLES_PER_LEG = 48;

export interface Obstacle {
  x: number;
  z: number;
  radius: number;
}

export interface Site {
  /** Where the rover parks. */
  x: number;
  z: number;
  /** Index of the parking spot in `path`. */
  index: number;
  /** Where the landmark stands: left of the route, just past the parking spot. */
  landmark: { x: number; z: number; heading: number };
}

/** Small seeded generator, so the terrain is the same on every visit. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (low: number, high: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function valueNoise(random: () => number): (x: number, z: number) => number {
  const lattice = Float32Array.from({ length: 4096 }, () => random() * 2 - 1);
  const at = (x: number, z: number) => lattice[(x & 63) + (z & 63) * 64] ?? 0;
  return (x, z) => {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const u = smooth(0, 1, x - ix);
    const v = smooth(0, 1, z - iz);
    return mix(
      mix(at(ix, iz), at(ix + 1, iz), u),
      mix(at(ix, iz + 1), at(ix + 1, iz + 1), u),
      v,
    );
  };
}

// The route spirals clockwise, so every landmark stands on the outside of the turn.
const START: [number, number] = [-30, 44];
const PARKING: [number, number][] = [
  [-40, 12],
  [-20, -30],
  [20, -32],
  [38, 2],
  [14, 26],
];

const CRATERS = [
  { x: -2, z: -4, radius: 13, depth: 2.6 },
  { x: -14, z: 25, radius: 6, depth: 1.3 },
  { x: 3, z: -48, radius: 7, depth: 1.5 },
  { x: 38, z: 38, radius: 9, depth: 2 },
  { x: -48, z: -20, radius: 6, depth: 1.4 },
  { x: 18, z: 5, radius: 4, depth: 0.8 },
];

export class Terrain {
  readonly path: Vector3[] = [];
  readonly sites: Site[] = [];
  readonly obstacles: Obstacle[] = [];
  readonly objects: Object3D[] = [];
  private readonly heights = new Float32Array((SEGMENTS + 1) ** 2);
  private readonly random = seeded(2468);

  constructor(palette: Palette, stopCount: number) {
    this.layOutRoute(Math.min(stopCount, PARKING.length));
    this.fillHeights();
    for (const point of this.path) point.y = this.height(point.x, point.z);
    this.objects.push(this.buildGround(palette), this.buildRoute(palette), this.buildRocks(palette));
  }

  /** Ground height, read from the same grid the mesh is built from. */
  height(x: number, z: number): number {
    const last = SEGMENTS - 1e-3;
    const gx = Math.min(last, Math.max(0, x / CELL + SEGMENTS / 2));
    const gz = Math.min(last, Math.max(0, z / CELL + SEGMENTS / 2));
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const at = (dx: number, dz: number) =>
      this.heights[ix + dx + (iz + dz) * (SEGMENTS + 1)] ?? 0;
    return mix(mix(at(0, 0), at(1, 0), gx - ix), mix(at(0, 1), at(1, 1), gx - ix), gz - iz);
  }

  normal(x: number, z: number, target: Vector3): Vector3 {
    const d = 0.7;
    return target
      .set(
        this.height(x - d, z) - this.height(x + d, z),
        2 * d,
        this.height(x, z - d) - this.height(x, z + d),
      )
      .normalize();
  }

  nearestPathIndex(x: number, z: number): number {
    let best = 0;
    let distance = Infinity;
    this.path.forEach((point, index) => {
      const d = Math.hypot(point.x - x, point.z - z);
      if (d < distance) {
        distance = d;
        best = index;
      }
    });
    return best;
  }

  private layOutRoute(count: number): void {
    const controls = [START, ...PARKING.slice(0, count)].map(([x, z]) => new Vector3(x, 0, z));
    const curve = new CatmullRomCurve3(controls, false, 'centripetal');
    this.path.push(...curve.getPoints(count * SAMPLES_PER_LEG));

    for (let stop = 1; stop <= count; stop++) {
      const index = stop * SAMPLES_PER_LEG;
      const { x, z } = curve.getPoint(stop / count);
      const forward = curve.getTangent(stop / count);
      const left = { x: forward.z, z: -forward.x };
      this.sites.push({
        x,
        z,
        index,
        landmark: {
          x: x + left.x * 4.6 + forward.x * 8,
          z: z + left.z * 4.6 + forward.z * 8,
          // Models face +z. Turn them back toward the parked rover.
          heading: Math.atan2(-left.x * 4.6 - forward.x * 8, -left.z * 4.6 - forward.z * 8),
        },
      });
    }
  }

  private fillHeights(): void {
    const noise = valueNoise(this.random);
    for (let iz = 0; iz <= SEGMENTS; iz++) {
      for (let ix = 0; ix <= SEGMENTS; ix++) {
        const x = (ix - SEGMENTS / 2) * CELL;
        const z = (iz - SEGMENTS / 2) * CELL;

        let toRoute = Infinity;
        for (const point of this.path) {
          toRoute = Math.min(toRoute, Math.hypot(point.x - x, point.z - z));
        }

        const hills = noise(x / 19, z / 19) * 2.6 + noise(x / 8 + 9, z / 8 + 5) * 0.8;
        const grain = noise(x / 2.6 + 31, z / 2.6 + 17) * 0.09;
        let y = hills * mix(0.3, 1, smooth(3, 16, toRoute)) + grain;

        for (const crater of CRATERS) {
          const r = Math.hypot(x - crater.x, z - crater.z) / crater.radius;
          if (r > 2) continue;
          const bowl = r < 1 ? (r * r - 1) * crater.depth : 0;
          const rim = Math.exp(-(((r - 1.05) / 0.22) ** 2)) * crater.depth * 0.4;
          y += (bowl + rim) * smooth(1, 6, toRoute);
        }

        for (const { landmark } of this.sites) {
          const d = Math.hypot(x - landmark.x, z - landmark.z);
          y = mix(PAD_HEIGHT, y, smooth(3.6, 8, d));
        }

        const edge = Math.hypot(x, z);
        y += smooth(WORLD_RADIUS - 4, SIZE / 2, edge) * 12;
        this.heights[ix + iz * (SEGMENTS + 1)] = y;
      }
    }
  }

  private buildGround(palette: Palette): Mesh {
    const geometry = new PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS).rotateX(-Math.PI / 2);
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) position.setY(i, this.heights[i] ?? 0);
    geometry.computeVertexNormals();

    // Contour lines, as on a survey map. Every fourth one is heavier.
    palette.ground.onBeforeCompile = (shader) => {
      shader.uniforms.uContour = palette.contour;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vRise;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRise = position.y;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vRise;
          uniform vec3 uContour;
          float contour(float level, float width) {
            float step = max(fwidth(level), 1e-5);
            float line = 1.0 - smoothstep(width - 0.5, width + 0.5, abs(fract(level - 0.5) - 0.5) / step);
            return line * (1.0 - smoothstep(0.15, 0.45, step));
          }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float level = vRise / ${CONTOUR_INTERVAL.toFixed(2)};
          float ink = max(contour(level, 0.6) * 0.5, contour(level / 4.0, 1.1) * 0.85);
          diffuseColor.rgb = mix(diffuseColor.rgb, uContour, ink);`,
        );
    };

    const ground = new Mesh(geometry, palette.ground);
    ground.receiveShadow = true;
    return ground;
  }

  /** The dashed traverse line between stops. */
  private buildRoute(palette: Palette): InstancedMesh {
    const dash = new PlaneGeometry(0.16, 0.9).rotateX(-Math.PI / 2);
    const spots: { x: number; z: number; heading: number }[] = [];
    let travelled = 0;
    this.path.forEach((point, i) => {
      const next = this.path[i + 1];
      if (!next) return;
      travelled += point.distanceTo(next);
      if (travelled < 2) return;
      travelled = 0;
      spots.push({
        x: point.x,
        z: point.z,
        heading: Math.atan2(next.x - point.x, next.z - point.z),
      });
    });
    const route = new InstancedMesh(dash, palette.warm, spots.length);
    spots.forEach(({ x, z, heading }, i) => {
      route.setMatrixAt(i, this.decal(x, z, heading, 0.05));
    });
    return route;
  }

  private readonly decalObject = new Object3D();
  private readonly decalNormal = new Vector3();
  private readonly decalAhead = new Vector3();

  /** Matrix for something lying flat on the slope at x, z. */
  decal(x: number, z: number, heading: number, lift: number) {
    const object = this.decalObject;
    this.normal(x, z, this.decalNormal);
    object.position.set(x, this.height(x, z) + lift, z);
    object.up.copy(this.decalNormal);
    this.decalAhead.set(Math.sin(heading), 0, Math.cos(heading));
    this.decalAhead.addScaledVector(this.decalNormal, -this.decalAhead.dot(this.decalNormal));
    object.lookAt(this.decalAhead.add(object.position));
    object.updateMatrix();
    return object.matrix;
  }

  private buildRocks(palette: Palette): InstancedMesh {
    const { random } = this;
    const geometry: BufferGeometry = new IcosahedronGeometry(1, 0);
    // Move shared corners together so the rocks look chipped but stay closed.
    const position = geometry.getAttribute('position') as BufferAttribute;
    const nudge = new Map<string, number>();
    for (let i = 0; i < position.count; i++) {
      const corner = [position.getX(i), position.getY(i), position.getZ(i)] as const;
      const key = corner.map((n) => n.toFixed(3)).join();
      const scale = nudge.get(key) ?? 0.75 + random() * 0.4;
      nudge.set(key, scale);
      position.setXYZ(i, corner[0] * scale, corner[1] * scale, corner[2] * scale);
    }
    geometry.computeVertexNormals();

    const count = 260;
    const rocks = new InstancedMesh(geometry, palette.rock, count);
    const object = new Object3D();
    let placed = 0;
    while (placed < count) {
      const angle = random() * Math.PI * 2;
      const reach = Math.sqrt(random()) * (WORLD_RADIUS + 8);
      const x = Math.cos(angle) * reach;
      const z = Math.sin(angle) * reach;
      const size = 0.12 + random() ** 5 * 1.5;
      const near = this.path[this.nearestPathIndex(x, z)];
      if (near && Math.hypot(near.x - x, near.z - z) < 2.6 + size) continue;
      if (this.sites.some(({ landmark: l }) => Math.hypot(l.x - x, l.z - z) < 5 + size)) continue;
      object.position.set(x, this.height(x, z) + size * 0.2, z);
      object.rotation.set(random() * 6, random() * 6, random() * 6);
      object.scale.set(size, size * 0.8, size * 1.1);
      object.updateMatrix();
      rocks.setMatrixAt(placed++, object.matrix);
      if (size > 0.45) this.obstacles.push({ x, z, radius: size * 0.9 });
    }
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    return rocks;
  }
}
