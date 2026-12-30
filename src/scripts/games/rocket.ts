import {
  EARTH_RADIUS,
  MIN_THROTTLE,
  ORBIT_PERIGEE,
  Q_LIMIT,
  STAGES,
  TARGET_ALTITUDE,
  canStage,
  coast,
  createFlight,
  guide,
  read,
  separate,
  step,
  type Flight,
  type Outcome,
  type Readout,
} from './rocket-flight';
import type { GameContext, GameModule } from './types';

const DEGREES = 180 / Math.PI;
const TAU = Math.PI * 2;
const BEST_KEY = 'rocket-best';

const css = `
.rocket { position: relative; display: grid; gap: 0.5rem; }
.rocket:focus { outline: 2px solid transparent; }
.rocket:focus .rocket-view { border-color: var(--accent); }
.rocket-status { min-height: 2.6em; font-size: 0.8125rem; line-height: 1.3; }
.rocket-view { display: block; width: 100%; border: 1px solid var(--border); }
.rocket-controls { display: flex; gap: 0.375rem; }
.rocket-controls button {
  flex: 1 1 2.75rem;
  min-width: 0;
  min-height: 2.75rem;
  padding: 0.125rem;
  border: 1px solid var(--border-strong);
  border-radius: 2px;
  background: none;
  color: var(--ink);
  font: 400 0.875rem/1.2 var(--mono);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.rocket-controls button:hover { border-color: var(--accent); }
.rocket-controls button:active { background: var(--bg-subtle); }
.rocket-controls small { display: block; color: var(--muted); font-size: 0.6875rem; }
.rocket-controls .rocket-main { flex: 3 1 6rem; }
.rocket-controls [aria-disabled='true'] { border-color: var(--border); color: var(--muted); }
/* On the same line as the terminal's Exit game button, which follows the game. */
.rocket-pause { position: absolute; top: 100%; right: 0; padding: 0.6rem 0 0.6rem 1.5rem; }
.rocket-pause[hidden] { display: none; }
@media (hover: none) and (pointer: coarse) {
  .rocket-main small { display: none; }
}
/* Short touch screens, such as a phone on its side, put the controls beside the view. */
@media (any-pointer: coarse) and (max-height: 500px) {
  .rocket {
    grid-template:
      'status status status status' auto
      'up view less more' 1fr
      'over view main main' 1fr / 4rem minmax(0, 1fr) 3rem 3rem;
  }
  .rocket-status { grid-area: status; }
  .rocket-view { grid-area: view; }
  .rocket-controls { display: contents; }
  .rocket-controls [data-hold='up'] { grid-area: up; }
  .rocket-controls [data-hold='over'] { grid-area: over; }
  .rocket-controls [data-hold='more'] { grid-area: more; }
  .rocket-controls [data-hold='less'] { grid-area: less; }
  .rocket-controls .rocket-main { grid-area: main; }
}
`;

type Hold = 'up' | 'over' | 'less' | 'more';
type Phase = 'pad' | 'flight' | 'paused' | 'over';

const keys: Record<string, Hold> = {
  ArrowLeft: 'up',
  KeyA: 'up',
  ArrowRight: 'over',
  KeyD: 'over',
  ArrowDown: 'less',
  KeyS: 'less',
  ArrowUp: 'more',
  KeyW: 'more',
};

const losses: Record<Exclude<Outcome, 'orbit' | 'short'>, string> = {
  pressure: 'Broke up: too much dynamic pressure. Throttle down as Q nears its limit.',
  'side-load': 'Broke up: the nose was too far off the direction of travel in thick air.',
  ground: 'Hit the ground. Stay on the dashed guide and try again.',
};

/* ---------- Formatting ---------- */

const km = (meters: number) =>
  Number.isFinite(meters) ? Math.round(meters / 1000).toLocaleString('en-US') : '–';
const clock = (seconds: number) =>
  `T+${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const tonnes = (kilograms: number) => `${(kilograms / 1000).toFixed(1)} t`;

/* ---------- Best result: propellant left, in kilograms ---------- */

function getBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(Math.round(value)));
  } catch {
    // Storage can be blocked. The result still shows for this flight.
  }
}

/* ---------- Colors ---------- */

const colorNames = ['bg', 'bg-subtle', 'border', 'border-strong', 'ink', 'muted', 'accent', 'accent-warm'] as const;
type Palette = Record<(typeof colorNames)[number], string>;

/** The tokens use light-dark(), which canvas can't read, so let the browser resolve them. */
function readPalette(host: HTMLElement): Palette {
  const probe = document.createElement('span');
  host.append(probe);
  const palette = Object.fromEntries(
    colorNames.map((name) => {
      probe.style.color = `var(--${name})`;
      return [name, getComputedStyle(probe).color];
    }),
  ) as Palette;
  probe.remove();
  return palette;
}

/* ---------- Game ---------- */

function start({ container, reducedMotion, getTheme }: GameContext): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;

  const style = document.createElement('style');
  style.textContent = css;
  const status = document.createElement('p');
  status.className = 'rocket-status';
  status.setAttribute('role', 'status');
  const canvas = document.createElement('canvas');
  canvas.className = 'rocket-view';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Side view of the rocket, its instruments, and its path to orbit');
  const controls = document.createElement('div');
  controls.className = 'rocket-controls';
  container.classList.add('rocket');
  container.append(style, status, canvas, controls);

  const g = canvas.getContext('2d');
  if (!g) throw new Error('Canvas is not available');

  let theme = getTheme();
  let colors = readPalette(container);
  const mono = getComputedStyle(container).fontFamily;

  /* State */

  let flight: Flight;
  let now: Readout;
  let phase: Phase = 'pad';
  let trail: [number, number][] = [];
  let ahead: [number, number][] = [];
  /** Seconds of play since staging and since the flight ended. */
  let sinceStaging = Infinity;
  let sinceEnd = 0;
  let sky = 0;
  let span = 300e3;
  let ceiling = 260e3;
  const held = new Set<Hold>();

  const say = (text: string) => {
    if (status.textContent !== text) status.textContent = text;
  };

  function reset(): void {
    flight = createFlight();
    now = read(flight);
    phase = 'pad';
    trail = [[0, 0]];
    ahead = [];
    sinceStaging = Infinity;
    sinceEnd = 0;
    span = 300e3;
    ceiling = 260e3;
    held.clear();
    say(
      `Reach orbit: get the perigee above ${km(ORBIT_PERIGEE)} km. Follow the dashed guide and watch Q.`,
    );
  }

  /* Controls */

  function addButton(symbol: string, caption: string, label?: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    const small = document.createElement('small');
    small.textContent = caption;
    button.append(symbol, small);
    if (label) button.setAttribute('aria-label', label);
    controls.append(button);
    return button;
  }

  function addHold(hold: Hold, symbol: string, caption: string, label: string): void {
    const button = addButton(symbol, caption, label);
    button.dataset.hold = hold;
    const release = () => held.delete(hold);
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      // Keep focus on the game, so Space still launches and stages after a click here.
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      held.add(hold);
    });
    button.addEventListener('lostpointercapture', release);
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    button.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') held.add(hold);
    });
    button.addEventListener('keyup', release);
    button.addEventListener('blur', release);
  }

  addHold('up', '←', 'pitch', 'Pitch up');
  addHold('over', '→', 'pitch', 'Pitch over, toward the horizon');
  const main = addButton('Launch', 'space');
  main.className = 'rocket-main';
  const mainLabel = main.firstChild as Text;
  addHold('less', '↓', 'power', 'Throttle down');
  addHold('more', '↑', 'power', 'Throttle up');

  const pauseButton = document.createElement('button');
  pauseButton.type = 'button';
  pauseButton.className = 'text-button rocket-pause';
  pauseButton.textContent = 'Pause';
  pauseButton.hidden = true;
  container.append(pauseButton);

  function pause(): void {
    held.clear();
    if (phase !== 'flight') return;
    phase = 'paused';
    say('Paused.');
  }

  function act(): void {
    if (phase === 'pad') {
      phase = 'flight';
      say('Liftoff. Follow the dashed guide as it tips over.');
    } else if (phase === 'paused') {
      phase = 'flight';
      say('Back in flight.');
    } else if (phase === 'over') {
      // A late press of Space should not skip the result.
      if (sinceEnd > 0.8) reset();
    } else if (canStage(flight)) {
      separate(flight);
      sinceStaging = 0;
      say('Stage 2 is burning. Hold the guide while the perigee climbs.');
    }
  }

  main.addEventListener('pointerdown', (event) => event.preventDefault());
  main.addEventListener('click', act);
  pauseButton.addEventListener('pointerdown', (event) => event.preventDefault());
  pauseButton.addEventListener('click', () => {
    pause();
    // The button hides while paused, so hand its focus back to the game.
    container.focus();
  });

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const hold = keys[event.code];
      if (hold) {
        event.preventDefault();
        held.add(hold);
      } else if (event.code === 'KeyP' && !event.repeat) {
        if (phase === 'flight') pause();
        else if (phase === 'paused') act();
      } else if (event.key === ' ' && !(event.target as HTMLElement).closest?.('button, a')) {
        event.preventDefault();
        if (!event.repeat) act();
      }
    },
    { signal },
  );
  document.addEventListener(
    'keyup',
    (event) => {
      const hold = keys[event.code];
      if (hold) held.delete(hold);
    },
    { signal },
  );
  window.addEventListener('blur', pause, { signal });
  document.addEventListener('visibilitychange', () => document.hidden && pause(), { signal });

  /* Simulation */

  /** Flight seconds per second of play: real time off the pad, faster once under way. */
  const warp = () => {
    if (flight.stage === 1) return Math.min(8, 3 + sinceStaging);
    return Math.min(4, 1 + Math.max(0, flight.time - 4) / 5);
  };

  function finish(outcome: Outcome): void {
    phase = 'over';
    sinceEnd = 0;
    held.clear();
    if (outcome === 'orbit') {
      const left = flight.propellant;
      const best = getBest();
      if (left > best) saveBest(left);
      const record = left > best ? 'Your best yet.' : `Your best is ${tonnes(best)}.`;
      say(
        `Orbit: ${km(now.perigee)} × ${km(now.apogee)} km at ${clock(flight.time)}, with ${tonnes(left)} of propellant left. ${record}`,
      );
    } else if (outcome === 'short') {
      say(
        now.perigee > 0
          ? `Out of propellant just short of orbit. Perigee: ${km(now.perigee)} km.`
          : 'Out of propellant. Tip over sooner: orbit is mostly sideways speed.',
      );
    } else {
      say(losses[outcome]);
    }
  }

  function coach(): void {
    if (now.q > Q_LIMIT * 0.8 && now.q > 0) {
      say('Q is near its limit. Throttle down until it drops.');
    } else if (now.sideLoad > 0.85) {
      say('Too much side load. Bring the nose back to the solid path line.');
    } else if (flight.stage === 0 && flight.propellant === 0) {
      say('Stage 1 is empty. Drop it now.');
    } else if (canStage(flight)) {
      say('Stage 1 is running low. Stage when it is empty.');
    } else if (flight.stage === 0 && now.q < Q_LIMIT * 0.6 && now.altitude > 14e3) {
      say(flight.throttle < 1 ? 'Past max Q. Throttle back up.' : 'Past max Q.');
    }
  }

  function advance(dt: number): void {
    const turn = 0.32 * dt;
    if (held.has('up')) flight.pitch = Math.min(Math.PI * 0.6, flight.pitch + turn);
    if (held.has('over')) flight.pitch = Math.max(-Math.PI / 4, flight.pitch - turn);
    if (held.has('less')) flight.throttle = Math.max(MIN_THROTTLE, flight.throttle - 0.8 * dt);
    if (held.has('more')) flight.throttle = Math.min(1, flight.throttle + 0.8 * dt);

    const seconds = dt * warp();
    const steps = Math.ceil(seconds / 0.05);
    for (let i = 0; i < steps && !flight.outcome; i += 1) step(flight, seconds / steps);
    now = read(flight);
    sinceStaging += dt;

    const last = trail.at(-1);
    if (!last || Math.hypot(now.downrange - last[0], now.altitude - last[1]) > 1500) {
      trail.push([now.downrange, now.altitude]);
    }
    const ease = 1 - Math.exp(-dt * 2);
    span += (Math.max(300e3, now.downrange * 1.45) - span) * ease;
    ceiling += (Math.max(260e3, now.altitude * 1.2) - ceiling) * ease;
    ahead = coast(flight, span);

    if (flight.outcome) finish(flight.outcome);
    else coach();
  }

  /* Drawing */

  let width = 0;
  let height = 0;
  let ratio = 1;

  function text(value: string, x: number, y: number, color: string, size = 11): void {
    if (!g) return;
    g.font = `${size}px ${mono}`;
    // A halo keeps the rules, stars, and paths from running through the letters.
    g.strokeStyle = colors.bg;
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.strokeText(value, x, y);
    g.lineWidth = 1;
    g.fillStyle = color;
    g.fillText(value, x, y);
  }

  function segment(x1: number, y1: number, x2: number, y2: number, color: string, dash: number[] = []): void {
    if (!g) return;
    g.setLineDash(dash);
    g.strokeStyle = color;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
    g.setLineDash([]);
  }

  function polyline(points: [number, number][], color: string, dash: number[] = []): void {
    if (!g || points.length < 2) return;
    g.setLineDash(dash);
    g.strokeStyle = color;
    g.beginPath();
    for (const [x, y] of points) g.lineTo(x, y);
    g.stroke();
    g.setLineDash([]);
  }

  /** Engraved sky: the rules spread apart and fade as the air thins, then the stars come out. */
  function drawSky(w: number, h: number): void {
    if (!g) return;
    const altitude = Math.max(0, now.altitude);
    const air = Math.max(0, 1 - altitude / 90e3);
    if (air > 0) {
      const gap = 9 + altitude / 1500;
      g.globalAlpha = air;
      for (let y = sky % gap; y < h; y += gap) segment(0, y, w, y, colors.border);
      g.globalAlpha = 1;
    }
    const night = Math.min(1, Math.max(0, (altitude - 45e3) / 50e3));
    if (night > 0) {
      g.globalAlpha = night;
      g.fillStyle = colors.muted;
      for (let i = 0; i < 46; i += 1) {
        const x = (((i * 0.61803 * w - now.downrange / 9000) % w) + w) % w;
        const y = ((i * 0.75488) % 1) * h;
        const size = i % 5 === 0 ? 1.6 : 1;
        g.fillRect(x, y, size, size);
      }
      g.globalAlpha = 1;
      // The curve of the Earth rises into view below.
      const rise = 26 * night;
      const radius = w * 1.7;
      g.beginPath();
      g.arc(w / 2, h - rise + radius, radius, 0, TAU);
      g.fillStyle = colors['bg-subtle'];
      g.fill();
      g.strokeStyle = colors['border-strong'];
      g.stroke();
    }
  }

  function drawPad(x: number, base: number, w: number, h: number): void {
    if (!g) return;
    const ground = base + now.altitude * 1.2;
    if (ground > h + 90) return;
    const shift = x - now.downrange * 1.2;
    g.fillStyle = colors['bg-subtle'];
    // Wider than the view, which may be zoomed out.
    g.fillRect(-w, ground, w * 3, h * 2);
    segment(-w, ground, w * 2, ground, colors['border-strong']);
    g.strokeStyle = colors['border-strong'];
    g.strokeRect(shift - 26, ground - 84, 8, 84);
    for (let y = 12; y < 84; y += 12) {
      segment(shift - 26, ground - y, shift - 18, ground - y - 12, colors['border-strong']);
    }
    if (flight.time === 0) segment(shift - 18, ground - 66, shift - 6, ground - 66, colors['border-strong']);
  }

  function body(half: number, top: number, bottom: number, fill: number): void {
    if (!g) return;
    g.fillStyle = colors.bg;
    g.fillRect(-half, top, half * 2, bottom - top);
    const level = (bottom - top) * fill;
    g.globalAlpha = 0.45;
    g.fillStyle = colors.accent;
    g.fillRect(-half, bottom - level, half * 2, level);
    g.globalAlpha = 1;
    g.strokeStyle = colors.ink;
    g.strokeRect(-half, top, half * 2, bottom - top);
  }

  function nozzle(y: number, half: number): void {
    if (!g) return;
    g.beginPath();
    g.moveTo(-half * 0.5, y);
    g.lineTo(-half, y + 6);
    g.lineTo(half, y + 6);
    g.lineTo(half * 0.5, y);
    g.closePath();
    g.fillStyle = colors.ink;
    g.fill();
  }

  /** The plume widens as the surrounding air pressure drops. */
  function plume(y: number): void {
    if (!g || phase === 'pad' || flight.propellant <= 0) return;
    const flicker = reducedMotion || phase !== 'flight' ? 1 : 0.88 + Math.random() * 0.24;
    const length = (flight.stage === 0 ? 46 : 34) * flight.throttle * flicker;
    const spread = 5 + 11 * Math.min(1, now.altitude / 60e3);
    for (const [scale, alpha] of [
      [1, 0.3],
      [0.55, 0.75],
    ] as const) {
      g.globalAlpha = alpha;
      g.fillStyle = colors['accent-warm'];
      g.beginPath();
      g.moveTo(-4 * scale, y);
      g.quadraticCurveTo(-spread * scale, y + length * 0.4 * scale, 0, y + length * scale);
      g.quadraticCurveTo(spread * scale, y + length * 0.4 * scale, 4 * scale, y);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  function booster(fill: number): void {
    body(5.5, -8, 42, fill);
    nozzle(42, 5);
  }

  function upperStage(fill: number): void {
    if (!g) return;
    body(5.5, -26, -10, fill);
    g.beginPath();
    g.moveTo(-7, -26);
    g.lineTo(-7, -37);
    g.quadraticCurveTo(-6, -46, 0, -50);
    g.quadraticCurveTo(6, -46, 7, -37);
    g.lineTo(7, -26);
    g.closePath();
    g.fillStyle = colors.bg;
    g.fill();
    g.strokeStyle = colors.ink;
    g.stroke();
  }

  function drawRocket(x: number, y: number): void {
    if (!g) return;
    const broken = flight.outcome && flight.outcome !== 'orbit' && flight.outcome !== 'short';
    g.save();
    g.translate(x, y);

    if (phase !== 'pad' && !broken) {
      const cue = guide(flight, now);
      segment(
        Math.cos(cue) * 58, -Math.sin(cue) * 58,
        Math.cos(cue) * 104, -Math.sin(cue) * 104,
        colors.accent, [5, 4],
      );
      if (now.speed > 30) {
        segment(
          Math.cos(now.path) * 58, -Math.sin(now.path) * 58,
          Math.cos(now.path) * 76, -Math.sin(now.path) * 76,
          colors.muted,
        );
      }
    }

    g.rotate(Math.PI / 2 - flight.pitch);
    const fill = flight.propellant / STAGES[flight.stage].propellant;
    if (broken) {
      const drift = reducedMotion ? 18 : 6 + 30 * (1 - Math.exp(-sinceEnd * 1.5));
      const pieces: [number, number, number, () => void][] = [[-0.5, -0.8, -0.6, () => upperStage(0)]];
      if (flight.stage === 0) pieces.push([0.7, 0.5, 0.9, () => booster(0)]);
      for (const [dx, dy, spin, draw] of pieces) {
        g.save();
        g.translate(dx * drift, dy * drift);
        g.rotate((spin * drift) / 30);
        draw();
        g.restore();
      }
    } else if (flight.stage === 0) {
      plume(48);
      booster(fill);
      upperStage(1);
    } else {
      if (sinceStaging < 3) {
        g.save();
        g.globalAlpha = 1 - sinceStaging / 3;
        g.translate(sinceStaging * -4, 10 + sinceStaging * 34);
        g.rotate(reducedMotion ? 0 : sinceStaging * -0.25);
        g.strokeStyle = colors.muted;
        g.strokeRect(-5.5, -8, 11, 50);
        g.restore();
      }
      plume(-4);
      nozzle(-10, 5);
      upperStage(fill);
    }
    g.restore();
  }

  function drawInstruments(w: number, h: number): void {
    if (!g) return;
    const pad = 10;
    // A short view puts each value beside its label instead of below it.
    const short = h < 120;
    const row = short ? Math.min(24, (h - 26) / 3) : Math.min(34, (h - 38) / 3);
    const readings: [string, string][] = [
      ['Altitude', `${(Math.max(0, now.altitude) / 1000).toFixed(now.altitude < 1e5 ? 1 : 0)} km`],
      ['Speed', `${Math.round(now.speed).toLocaleString('en-US')} m/s`],
      ['Apogee', `${km(phase === 'pad' ? 0 : Math.max(0, now.apogee))} km`],
      ['Perigee', now.perigee > 0 && phase !== 'pad' ? `${km(now.perigee)} km` : 'below ground'],
    ];
    g.textAlign = 'left';
    readings.forEach(([label, value], i) => {
      text(label, pad, 18 + i * row, colors.muted);
      if (short) text(value, pad + 62, 18 + i * row, colors.ink);
      else text(value, pad, 32 + i * row, colors.ink, 12);
    });

    const size = 88;
    const drop = short ? 4 : 7;
    const left = w - pad - size;
    const load = Math.max(now.q / Q_LIMIT, now.sideLoad);
    const gauges: [string, string, number, string][] = [
      ['Q', `${(now.q / 1000).toFixed(0)}/${Q_LIMIT / 1000} kPa`, load, load > 0.8 ? colors['accent-warm'] : colors.accent],
      ['Power', `${Math.round(flight.throttle * 100)}%`, flight.throttle, colors.accent],
      [
        `Stage ${flight.stage + 1}`,
        `${Math.ceil((flight.propellant / STAGES[flight.stage].propellant) * 100)}%`,
        flight.propellant / STAGES[flight.stage].propellant,
        colors.accent,
      ],
      ['Pitch', `${Math.round(flight.pitch * DEGREES)}°`, -1, ''],
    ];
    gauges.forEach(([label, value, share, color], i) => {
      const y = 18 + i * row;
      g.textAlign = 'left';
      text(label, left, y, colors.muted);
      g.textAlign = 'right';
      text(value, w - pad, y, colors.ink);
      if (share < 0) return;
      segment(left, y + drop + 1.5, w - pad, y + drop + 1.5, colors['border-strong']);
      g.fillStyle = color;
      g.fillRect(left, y + drop, size * Math.min(1, share), 3);
    });
    g.textAlign = 'left';
  }

  function drawPath(top: number, w: number, h: number): void {
    if (!g) return;
    g.fillStyle = colors.bg;
    g.fillRect(0, top, w, h);
    segment(0, top + 0.5, w, top + 0.5, colors.border);
    const pad = 10;
    const base = top + h - 8;
    const place = ([downrange, altitude]: [number, number]): [number, number] => [
      pad + ((w - pad * 2) * downrange) / span,
      base - ((h - 14) * altitude) / ceiling,
    ];
    segment(pad, base, w - pad, base, colors['border-strong']);
    const target = place([0, TARGET_ALTITUDE])[1];
    segment(pad, target, w - pad, target, colors['border-strong'], [2, 4]);
    text(`${km(TARGET_ALTITUDE)} km`, pad, target + 12, colors.muted);

    g.save();
    g.beginPath();
    g.rect(0, top + 1, w, h - 1);
    g.clip();
    if (phase !== 'pad') polyline(ahead.map(place), colors.accent, [4, 3]);
    const here = place([now.downrange, now.altitude]);
    polyline([...trail.map(place), here], colors.ink);
    g.fillStyle = colors['accent-warm'];
    g.beginPath();
    g.arc(...here, 3, 0, TAU);
    g.fill();
    g.restore();

    g.textAlign = 'right';
    text(phase === 'pad' ? 'Path' : clock(flight.time), w - pad, base - 6, colors.muted);
    g.textAlign = 'left';
  }

  /** After insertion: the whole Earth, with altitudes stretched so the orbit is visible. */
  function drawOrbit(w: number, h: number): void {
    if (!g) return;
    const stretch = 5;
    const far = EARTH_RADIUS + Math.min(now.apogee, 2500e3) * stretch;
    const scale = (Math.min(w, h) / 2 - 16) / far;
    const radius = EARTH_RADIUS * scale;
    g.save();
    g.translate(w / 2, h / 2);

    g.beginPath();
    g.arc(0, 0, radius, 0, TAU);
    g.fillStyle = colors['bg-subtle'];
    g.fill();
    g.save();
    g.clip();
    for (let y = -radius; y < radius; y += 9) segment(-radius, y, radius, y, colors.border);
    g.restore();
    g.strokeStyle = colors['border-strong'];
    g.beginPath();
    g.arc(0, 0, radius, 0, TAU);
    g.stroke();

    const at = (angle: number, altitude: number): [number, number] => {
      const r = radius + altitude * stretch * scale;
      return [Math.sin(angle) * r, -Math.cos(angle) * r];
    };
    // Rebuild the ellipse from its apsides, turned so it passes through the insertion point.
    const high = now.apogee + EARTH_RADIUS;
    const low = now.perigee + EARTH_RADIUS;
    const e = (high - low) / (high + low);
    const semiLatus = low * (1 + e);
    const r = now.altitude + EARTH_RADIUS;
    const anomaly =
      Math.acos(Math.min(1, Math.max(-1, (semiLatus / r - 1) / (e || 1)))) * (now.vertical < 0 ? -1 : 1);
    const insertion = now.downrange / EARTH_RADIUS;
    const altitudeAt = (angle: number) =>
      semiLatus / (1 + e * Math.cos(angle - insertion + anomaly)) - EARTH_RADIUS;

    const orbit: [number, number][] = [];
    for (let i = 0; i <= 180; i += 1) {
      const angle = (i / 180) * TAU;
      orbit.push(at(angle, altitudeAt(angle)));
    }
    polyline(orbit, colors.accent);
    g.lineWidth = 1.75;
    polyline(
      trail.map(([downrange, altitude]) => at(downrange / EARTH_RADIUS, altitude)),
      colors['accent-warm'],
    );
    g.lineWidth = 1;

    const angle = insertion + (reducedMotion ? 0 : sinceEnd * 0.35);
    g.fillStyle = colors.ink;
    g.beginPath();
    g.arc(...at(angle, altitudeAt(angle)), 3.5, 0, TAU);
    g.fill();
    g.restore();

    text('Orbit', 10, 18, colors.muted);
    text(`${km(now.perigee)} × ${km(now.apogee)} km`, 10, 32, colors.ink, 12);
    text(`Altitude shown ×${stretch}`, 10, h - 10, colors.muted);
  }

  function draw(): void {
    if (!g || width === 0) return;
    if (getTheme() !== theme) {
      theme = getTheme();
      colors = readPalette(container);
    }
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.lineWidth = 1;
    g.fillStyle = colors.bg;
    g.fillRect(0, 0, width, height);
    if (flight.outcome === 'orbit') {
      drawOrbit(width, height);
      return;
    }
    const strip = Math.round(Math.min(76, height * 0.26));
    const scene = height - strip;
    const x = Math.round(width / 2);
    const y = Math.round(scene * 0.56);
    g.save();
    g.beginPath();
    g.rect(0, 0, width, scene);
    g.clip();
    drawSky(width, scene);
    const zoom = Math.min(1, scene / 125);
    g.save();
    g.translate(x, y);
    g.scale(zoom, zoom);
    g.translate(-x, -y);
    drawPad(x, y + 48, width, scene);
    drawRocket(x, y);
    g.restore();
    drawInstruments(width, scene);
    g.restore();
    drawPath(scene, width, strip);
  }

  /* Layout: fit the game and the Exit button into the terminal without scrolling. */

  const scroller = container.closest<HTMLElement>('[data-terminal-output]');
  const fit = () => {
    const below = (container.nextElementSibling as HTMLElement | null)?.offsetHeight ?? 0;
    const around = status.offsetHeight + controls.offsetHeight + below + 58;
    const room = (scroller?.clientHeight ?? 480) - around;
    width = canvas.clientWidth;
    height = Math.round(Math.min(420, Math.max(104, room)));
    ratio = Math.min(3, devicePixelRatio || 1);
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    draw();
    if (scroller) scroller.scrollTop = container.offsetTop - 16;
  };

  reset();
  const resize = new ResizeObserver(fit);
  resize.observe(scroller ?? container);
  fit();

  /* Loop */

  let shown = '';
  function updateMain(): void {
    const label =
      phase === 'pad' ? 'Launch'
      : phase === 'paused' ? 'Resume'
      : phase === 'over' ? 'Fly again'
      : flight.stage === 0 ? 'Stage'
      : 'Stage 2';
    const disabled = phase === 'flight' && !canStage(flight);
    pauseButton.hidden = phase !== 'flight';
    if (shown === label + disabled) return;
    shown = label + disabled;
    mainLabel.data = label;
    main.setAttribute('aria-disabled', String(disabled));
  }

  let previous = performance.now();
  let frame = requestAnimationFrame(function tick(time) {
    const dt = Math.min(0.05, Math.max(0, (time - previous) / 1000));
    previous = time;
    if (phase === 'flight') {
      if (!reducedMotion) sky += Math.min(240, now.vertical * 1.2) * dt;
      advance(dt);
    } else if (phase === 'over') {
      sinceEnd += dt;
    }
    updateMain();
    draw();
    frame = requestAnimationFrame(tick);
  });

  return () => {
    cancelAnimationFrame(frame);
    listeners.abort();
    resize.disconnect();
    container.classList.remove('rocket');
    container.replaceChildren();
  };
}

let stop: (() => void) | undefined;

const rocket: GameModule = {
  id: 'rocket',
  title: 'Rocket',
  mount(ctx) {
    stop?.();
    stop = start(ctx);
  },
  destroy() {
    stop?.();
    stop = undefined;
  },
};

export default rocket;
