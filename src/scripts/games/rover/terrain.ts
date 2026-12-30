import {
  BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  Object3D,
  PlaneGeometry,
  Vector3,
  type Matrix4,
} from 'three';
import type { Palette } from './palette';

const SIZE = 216;
const SEGMENTS = 260;
const CELL = SIZE / SEGMENTS;
/** The drivable area ends where the outer rim rises. */
export const WORLD_RADIUS = 80;
const CONTOUR_INTERVAL = 0.5;

export interface Spot {
  x: number;
  z: number;
}

export interface Obstacle extends Spot {
  radius: number;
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

const ring = (count: number, radius: number, offset: number): Spot[] =>
  Array.from({ length: count }, (_, i) => {
    const angle = ((i + offset) / count) * Math.PI * 2;
    return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius };
  });

/** Level pads where a memento can stand. There are more than there are mementos. */
export const PADS: readonly Spot[] = [...ring(4, 32, 0.5), ...ring(8, 62, 0)];

const CRATERS = [
  { x: 2, z: 38, radius: 11, depth: 2.6 },
  { x: -40, z: 2, radius: 10, depth: 2.4 },
  { x: 41, z: -4, radius: 8, depth: 2 },
  { x: -4, z: -40, radius: 9, depth: 2.2 },
  { x: 28, z: 52, radius: 6, depth: 1.4 },
  { x: -52, z: -26, radius: 6, depth: 1.5 },
  { x: 54, z: 24, radius: 5, depth: 1.2 },
  { x: -26, z: 50, radius: 5, depth: 1.2 },
];

export class Terrain {
  /** Boulders big enough to stop the rover. */
  readonly boulders: Obstacle[] = [];
  readonly objects: Object3D[] = [];
  private readonly heights = new Float32Array((SEGMENTS + 1) ** 2);
  private readonly random = seeded(2468);
  private readonly decalObject = new Object3D();
  private readonly decalNormal = new Vector3();
  private readonly decalAhead = new Vector3();

  constructor(palette: Palette) {
    this.fillHeights();
    this.objects.push(this.buildGround(palette), this.buildRocks(palette));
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

  /** Matrix for something lying flat on the slope at x, z. */
  decal(x: number, z: number, heading: number, lift: number): Matrix4 {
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

  private fillHeights(): void {
    const noise = valueNoise(this.random);
    for (let iz = 0; iz <= SEGMENTS; iz++) {
      for (let ix = 0; ix <= SEGMENTS; ix++) {
        const x = (ix - SEGMENTS / 2) * CELL;
        const z = (iz - SEGMENTS / 2) * CELL;
        const grain = noise(x / 2.6 + 31, z / 2.6 + 17) * 0.07;
        let y = noise(x / 19, z / 19) * 2.6 + noise(x / 8 + 9, z / 8 + 5) * 0.8 + grain;

        for (const crater of CRATERS) {
          const r = Math.hypot(x - crater.x, z - crater.z) / crater.radius;
          if (r > 2) continue;
          const bowl = r < 1 ? (r * r - 1) * crater.depth : 0;
          const rim = Math.exp(-(((r - 1.05) / 0.22) ** 2)) * crater.depth * 0.4;
          y += bowl + rim;
        }

        // The start and the pads sit between two contour lines, so they stay clean.
        y = mix(0.25, y, smooth(5, 13, Math.hypot(x, z)));
        for (const pad of PADS) {
          y = mix(0.25, y, smooth(4.5, 10, Math.hypot(x - pad.x, z - pad.z)));
        }
        y += smooth(WORLD_RADIUS - 5, SIZE / 2, Math.hypot(x, z)) * 14;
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

  private buildRocks(palette: Palette): InstancedMesh {
    const { random } = this;
    const geometry = new IcosahedronGeometry(1, 0);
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

    const count = 420;
    const rocks = new InstancedMesh(geometry, palette.rock, count);
    const object = new Object3D();
    let placed = 0;
    while (placed < count) {
      const angle = random() * Math.PI * 2;
      const reach = Math.sqrt(random()) * (WORLD_RADIUS + 10);
      const x = Math.cos(angle) * reach;
      const z = Math.sin(angle) * reach;
      const size = 0.12 + random() ** 4 * 1.7;
      if (Math.hypot(x, z) < 8 + size) continue;
      if (PADS.some((pad) => Math.hypot(pad.x - x, pad.z - z) < 7 + size)) continue;
      object.position.set(x, this.height(x, z) + size * 0.2, z);
      object.rotation.set(random() * 6, random() * 6, random() * 6);
      object.scale.set(size, size * 0.8, size * 1.1);
      object.updateMatrix();
      rocks.setMatrixAt(placed++, object.matrix);
      if (size > 0.5) this.boulders.push({ x, z, radius: size * 0.9 });
    }
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    return rocks;
  }
}
