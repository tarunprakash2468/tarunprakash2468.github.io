/**
 * Flight model for the rocket game: a two-stage point mass above a round, non-rotating Earth.
 * SI units and radians throughout. No DOM, so it can be run headless to tune the vehicle.
 */

const MU = 3.986e14;
const G0 = 9.80665;
export const EARTH_RADIUS = 6.371e6;

/** The flight counts as orbital once the low point of the orbit clears this altitude. */
export const ORBIT_PERIGEE = 150e3;
/** Altitude the guide steers for. */
export const TARGET_ALTITUDE = 200e3;
/** Dynamic pressure the airframe can hold indefinitely. */
export const Q_LIMIT = 25e3;
/** The same for the sideways part, when the nose is off the direction of travel. */
const SIDE_LIMIT = 5e3;
export const MIN_THROTTLE = 0.4;
/** The first stage can be dropped once it is down to this share of its propellant. */
export const STAGING_FRACTION = 0.25;

const DRAG_AREA = 4.5;
const PAYLOAD = 9e3;

interface Stage {
  dry: number;
  propellant: number;
  thrust: number;
  isp: number;
}

export const STAGES: readonly [Stage, Stage] = [
  { dry: 25e3, propellant: 400e3, thrust: 7.3e6, isp: 300 },
  { dry: 4e3, propellant: 108e3, thrust: 950e3, isp: 345 },
];

export type Outcome = 'orbit' | 'pressure' | 'side-load' | 'ground' | 'short';

export interface Flight {
  time: number;
  /** Position from the center of the Earth. The pad is at (0, EARTH_RADIUS), downrange is +x. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  stage: 0 | 1;
  propellant: number;
  throttle: number;
  /** Nose angle above the local horizon. */
  pitch: number;
  /** Overload suffered so far. The vehicle breaks up at 1. */
  damage: number;
  outcome?: Outcome;
}

export const createFlight = (): Flight => ({
  time: 0,
  x: 0,
  y: EARTH_RADIUS,
  vx: 0,
  vy: 0,
  stage: 0,
  propellant: STAGES[0].propellant,
  throttle: 1,
  pitch: Math.PI / 2,
  damage: 0,
});

export interface Readout {
  altitude: number;
  downrange: number;
  speed: number;
  vertical: number;
  horizontal: number;
  /** Direction of travel above the local horizon. */
  path: number;
  /** Dynamic pressure. */
  q: number;
  /** Dynamic pressure times the sine of the angle of attack, as a share of its limit. */
  sideLoad: number;
  apogee: number;
  perigee: number;
}

export function read(flight: Flight): Readout {
  const { x, y, vx, vy, pitch } = flight;
  const r = Math.hypot(x, y);
  const altitude = r - EARTH_RADIUS;
  const speed = Math.hypot(vx, vy);
  const vertical = (vx * x + vy * y) / r;
  const horizontal = (vx * y - vy * x) / r;
  const path = speed > 1 ? Math.atan2(vertical, horizontal) : pitch;
  const q = 0.5 * 1.225 * Math.exp(-Math.max(altitude, 0) / 8000) * speed * speed;

  const momentum = r * horizontal;
  const energy = (speed * speed) / 2 - MU / r;
  const eccentricity = Math.sqrt(Math.max(0, 1 + (2 * energy * momentum * momentum) / (MU * MU)));
  const semiLatus = (momentum * momentum) / MU;

  return {
    altitude,
    downrange: Math.atan2(x, y) * EARTH_RADIUS,
    speed,
    vertical,
    horizontal,
    path,
    q,
    sideLoad: (q * Math.abs(Math.sin(pitch - path))) / SIDE_LIMIT,
    apogee: energy < 0 ? (-MU / (2 * energy)) * (1 + eccentricity) - EARTH_RADIUS : Infinity,
    perigee: semiLatus / (1 + eccentricity) - EARTH_RADIUS,
  };
}

const mass = ({ stage, propellant }: Flight): number =>
  PAYLOAD +
  STAGES[stage].dry +
  propellant +
  (stage === 0 ? STAGES[1].dry + STAGES[1].propellant : 0);

export const canStage = ({ stage, propellant }: Flight): boolean =>
  stage === 0 && propellant <= STAGES[0].propellant * STAGING_FRACTION;

export function separate(flight: Flight): void {
  flight.stage = 1;
  flight.propellant = STAGES[1].propellant;
  flight.throttle = 1;
}

/** Advances the flight by `dt` seconds. Keep `dt` at 0.1 or less. */
export function step(flight: Flight, dt: number): void {
  if (flight.outcome) return;
  const { altitude, speed, q, sideLoad } = read(flight);
  const r = altitude + EARTH_RADIUS;
  const { thrust, isp } = STAGES[flight.stage];
  const m = mass(flight);

  const force = flight.propellant > 0 ? thrust * flight.throttle : 0;
  flight.propellant = Math.max(0, flight.propellant - (force / (isp * G0)) * dt);

  const upX = flight.x / r;
  const upY = flight.y / r;
  const push = force / m;
  const drag = speed > 0 ? (q * DRAG_AREA) / m / speed : 0;
  const gravity = MU / (r * r);
  const ax = push * (Math.sin(flight.pitch) * upX + Math.cos(flight.pitch) * upY);
  const ay = push * (Math.sin(flight.pitch) * upY - Math.cos(flight.pitch) * upX);
  flight.vx += (ax - gravity * upX - drag * flight.vx) * dt;
  flight.vy += (ay - gravity * upY - drag * flight.vy) * dt;
  flight.x += flight.vx * dt;
  flight.y += flight.vy * dt;
  flight.time += dt;

  const overPressure = q / Q_LIMIT - 1;
  const overSide = sideLoad - 1;
  flight.damage += (Math.max(0, overPressure) * 0.6 + Math.max(0, overSide) * 0.12) * dt;

  const now = read(flight);
  if (flight.damage >= 1) flight.outcome = overPressure > overSide ? 'pressure' : 'side-load';
  else if (now.altitude < 0) flight.outcome = 'ground';
  else if (now.perigee >= ORBIT_PERIGEE) flight.outcome = 'orbit';
  else if (flight.stage === 1 && flight.propellant === 0) flight.outcome = 'short';
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The pitch the on-screen guide suggests. */
export function guide(flight: Flight, now: Readout): number {
  if (flight.stage === 0) {
    if (now.altitude < 400) return Math.PI / 2;
    const program = Math.PI / 2 - 1.14 * Math.min(1, now.altitude / 65e3) ** 0.55;
    // Stay close to the direction of travel while the air is thick.
    const slack = now.q > 4e3 ? 0.12 : 0.35;
    return clamp(program, now.path - slack, now.path + slack);
  }
  // Settle at the target altitude: hold up whatever weight the horizontal speed does not yet carry.
  const r = now.altitude + EARTH_RADIUS;
  const acceleration = (STAGES[1].thrust * flight.throttle) / mass(flight);
  const weight = MU / (r * r) - now.horizontal ** 2 / r;
  const wanted = (TARGET_ALTITUDE - now.altitude) * 1.2e-4 - now.vertical * 0.022;
  return Math.asin(clamp((weight + wanted) / acceleration, -0.12, 0.8));
}

/** Unpowered path from here, as [downrange, altitude] pairs, until it lands or `range` runs out. */
export function coast(flight: Flight, range: number): [number, number][] {
  let { x, y, vx, vy } = flight;
  const dt = 4;
  const points: [number, number][] = [];
  for (let i = 0; i < 500; i += 1) {
    const r = Math.hypot(x, y);
    const downrange = Math.atan2(x, y) * EARTH_RADIUS;
    points.push([downrange, r - EARTH_RADIUS]);
    if (r < EARTH_RADIUS || downrange > range) break;
    const pull = (-MU / r ** 3) * dt;
    vx += x * pull;
    vy += y * pull;
    x += vx * dt;
    y += vy * dt;
  }
  return points;
}
