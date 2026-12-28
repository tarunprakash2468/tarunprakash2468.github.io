// Inlined on purpose: a plain import makes Astro add these styles to every page.
import styles from './invaders.css?inline';
import type { GameContext, GameModule } from './types';

/* ---------- Sprites: one character is one world unit ---------- */

type Sprite = readonly string[];

const SHIP: Sprite = [
  '......#......',
  '.....###.....',
  '.....###.....',
  '.###########.',
  '#############',
  '#############',
];

const BONUS: Sprite = [
  '.....#####.....',
  '...#########...',
  '.##.##.#.##.##.',
  '###############',
  '..###.....###..',
];

interface Kind {
  points: number;
  frames: readonly [Sprite, Sprite];
}

const PROBE: Kind = {
  points: 30,
  frames: [
    ['....#....', '...###...', '##.###.##', '#########', '##.###.##', '...#.#...', '..#...#..'],
    ['....#....', '#..###..#', '##.###.##', '.#######.', '...###...', '...#.#...', '...#.#...'],
  ],
};

const LANDER: Kind = {
  points: 20,
  frames: [
    [
      '...#####...',
      '..#######..',
      '.##.###.##.',
      '.#########.',
      '...#.#.#...',
      '..#..#..#..',
      '.##.....##.',
    ],
    [
      '...#####...',
      '..#######..',
      '.##.###.##.',
      '.#########.',
      '...#.#.#...',
      '...#.#.#...',
      '..##...##..',
    ],
  ],
};

const ORBITER: Kind = {
  points: 10,
  frames: [
    [
      '....###....',
      '.#########.',
      '###########',
      '##..###..##',
      '###########',
      '...##.##...',
      '##.......##',
    ],
    [
      '....###....',
      '.#########.',
      '###########',
      '##..###..##',
      '###########',
      '..##...##..',
      '...##.##...',
    ],
  ],
};

const SHIELD: Sprite = [
  '..#######..',
  '.#########.',
  '###########',
  '###########',
  '###########',
  '####...####',
  '###.....###',
];

/* ---------- Tuning: distances in world units, times in seconds ---------- */

const TICK = 1 / 60;
const MARGIN = 6;
const PITCH_X = 18;
const PITCH_Y = 14;
const BONUS_Y = 10;
const FIRST_ROW = 26;
const STEP_X = 3;
const STEP_Y = 7;
const SHIP_W = 13;
const SHIP_H = 6;
const SHIP_SPEED = 115;
const SHOT_SPEED = 280;
const SHOT_LENGTH = 6;
const FIRE_DELAY = 0.26;
const MAX_SHOTS = 3;
const CELL = 2;
const LIVES = 3;
const EXTRA_LIFE_AT = 2000;
const BEST_KEY = 'invaders-best';

interface Invader {
  x: number;
  y: number;
  kind: Kind;
  column: number;
}

interface Shot {
  x: number;
  y: number;
}

interface Spark extends Shot {
  vx: number;
  vy: number;
  life: number;
}

interface Shield {
  x: number;
  y: number;
  cells: boolean[][];
}

type State = 'ready' | 'playing' | 'paused' | 'over';
type Color = 'ink' | 'accent' | 'warm' | 'muted' | 'faint';

const COLORS: Record<Color, string> = {
  ink: '--ink',
  accent: '--accent',
  warm: '--accent-warm',
  muted: '--muted',
  faint: '--border-strong',
};

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const spriteWidth = (sprite: Sprite) => sprite[0]?.length ?? 0;

function readBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(score: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(score));
  } catch {
    // Storage can be blocked. The score still shows for this game.
  }
}

/* ---------- Simulation ---------- */

/** The game's rules, with no DOM. The view reads its fields and calls tick(). */
class World {
  score = 0;
  lives = LIVES;
  wave = 0;
  over = false;
  invaders: Invader[] = [];
  shields: Shield[] = [];
  shots: Shot[] = [];
  bombs: Shot[] = [];
  sparks: Spark[] = [];
  bonus: { x: number; direction: 1 | -1 } | undefined;
  frame: 0 | 1 = 0;
  shipX: number;
  readonly shipY: number;
  /** Seconds left of the pause before a wave starts moving. */
  intro = 0;
  /** Seconds left of protection after losing a ship. */
  safe = 0;

  private direction: 1 | -1 = 1;
  private total = 0;
  private stepIn = 0;
  private bombIn = 0;
  private bonusIn = 0;
  private reload = 0;
  private extraLife = false;

  constructor(
    readonly width: number,
    readonly height: number,
    private readonly effects: boolean,
  ) {
    this.shipX = (width - SHIP_W) / 2;
    this.shipY = height - 24;
    this.nextWave();
  }

  private nextWave(): void {
    this.wave += 1;
    const columns = clamp(Math.floor((this.width - 64) / PITCH_X), 7, 12);
    const kinds =
      columns > 9
        ? [PROBE, LANDER, ORBITER, ORBITER]
        : [PROBE, LANDER, LANDER, ORBITER, ORBITER];
    const left = (this.width - columns * PITCH_X) / 2;
    const top = FIRST_ROW + Math.min(this.wave - 1, 4) * STEP_Y;
    this.invaders = kinds.flatMap((kind, row) =>
      Array.from({ length: columns }, (_, column) => ({
        x: left + column * PITCH_X + (PITCH_X - spriteWidth(kind.frames[0])) / 2,
        y: top + row * PITCH_Y,
        kind,
        column,
      })),
    );
    this.total = this.invaders.length;

    const count = this.width > 260 ? 4 : 3;
    const shieldWidth = spriteWidth(SHIELD) * CELL;
    this.shields = Array.from({ length: count }, (_, index) => ({
      x: Math.round(((index + 0.5) * this.width) / count - shieldWidth / 2),
      y: this.shipY - 24,
      cells: SHIELD.map((row) => [...row].map((cell) => cell === '#')),
    }));

    this.shots = [];
    this.bombs = [];
    this.bonus = undefined;
    this.direction = 1;
    this.intro = 1.4;
    this.stepIn = 0;
    this.bombIn = 1;
    this.bonusIn = 12 + Math.random() * 8;
  }

  tick(move: number, fire: boolean): void {
    this.shipX = clamp(
      this.shipX + move * SHIP_SPEED * TICK,
      MARGIN,
      this.width - MARGIN - SHIP_W,
    );
    this.moveSparks();
    if (this.intro > 0) {
      this.intro -= TICK;
      return;
    }

    this.safe = Math.max(0, this.safe - TICK);
    this.reload -= TICK;
    if (fire && this.reload <= 0 && this.shots.length < MAX_SHOTS) {
      this.reload = FIRE_DELAY;
      this.shots.push({ x: this.shipX + SHIP_W / 2, y: this.shipY - SHOT_LENGTH });
    }

    this.moveInvaders();
    this.moveBonus();
    this.moveShots();
    this.dropBombs();
    this.moveBombs();
    if (!this.over && this.invaders.length === 0) this.nextWave();
  }

  private moveInvaders(): void {
    this.stepIn -= TICK;
    if (this.stepIn > 0) return;
    const pace = Math.max(0.55, 1 - (this.wave - 1) * 0.08);
    this.stepIn = Math.max(0.045, 0.55 * pace * (this.invaders.length / this.total));
    this.frame = this.frame ? 0 : 1;

    const blocked = this.invaders.some(({ x, kind }) => {
      const next = x + this.direction * STEP_X;
      return next < MARGIN || next + spriteWidth(kind.frames[0]) > this.width - MARGIN;
    });
    if (blocked) this.direction = this.direction === 1 ? -1 : 1;
    for (const invader of this.invaders) {
      if (blocked) invader.y += STEP_Y;
      else invader.x += this.direction * STEP_X;
      const { x, y, kind } = invader;
      const bottom = y + kind.frames[0].length;
      this.erode(x, y, x + spriteWidth(kind.frames[0]), bottom);
      if (bottom >= this.shipY) this.over = true;
    }
  }

  private moveBonus(): void {
    if (this.bonus) {
      this.bonus.x += this.bonus.direction * 45 * TICK;
      if (this.bonus.x < -spriteWidth(BONUS) || this.bonus.x > this.width) this.bonus = undefined;
      return;
    }
    this.bonusIn -= TICK;
    if (this.bonusIn > 0) return;
    this.bonusIn = 16 + Math.random() * 10;
    const direction = Math.random() < 0.5 ? 1 : -1;
    this.bonus = { direction, x: direction === 1 ? -spriteWidth(BONUS) : this.width };
  }

  private moveShots(): void {
    this.shots = this.shots.filter((shot) => {
      shot.y -= SHOT_SPEED * TICK;
      const { x, y } = shot;
      if (y + SHOT_LENGTH < 0 || this.hitShield(x, y, y + SHOT_LENGTH)) return false;

      const bomb = this.bombs.findIndex(
        (other) =>
          Math.abs(other.x - x) < 2.5 && other.y < y + SHOT_LENGTH && other.y + SHOT_LENGTH > y,
      );
      if (bomb >= 0) {
        this.bombs.splice(bomb, 1);
        this.burst(x, y, 4);
        return false;
      }

      const target = this.invaders.findIndex(
        ({ x: left, y: top, kind }) =>
          x >= left - 0.5 &&
          x <= left + spriteWidth(kind.frames[0]) + 0.5 &&
          y < top + kind.frames[0].length &&
          y + SHOT_LENGTH > top,
      );
      const [hit] = target >= 0 ? this.invaders.splice(target, 1) : [];
      if (hit) {
        this.addScore(hit.kind.points);
        this.burst(x, hit.y + 4, 10);
        return false;
      }

      if (
        this.bonus &&
        x >= this.bonus.x &&
        x <= this.bonus.x + spriteWidth(BONUS) &&
        y < BONUS_Y + BONUS.length &&
        y + SHOT_LENGTH > BONUS_Y
      ) {
        this.bonus = undefined;
        this.addScore(100 + 50 * Math.floor(Math.random() * 3));
        this.burst(x, BONUS_Y + 3, 16);
        return false;
      }
      return true;
    });
  }

  private dropBombs(): void {
    this.bombIn -= TICK;
    if (this.bombIn > 0 || this.invaders.length === 0) return;
    this.bombIn = Math.max(0.35, 1 - this.wave * 0.08) * (0.6 + Math.random() * 0.8);
    if (this.bombs.length >= Math.min(6, 2 + this.wave)) return;

    // The rows are listed top down, so the last invader seen in a column is its lowest.
    const lowest = [...new Map(this.invaders.map((invader) => [invader.column, invader])).values()];
    const distance = ({ x }: Invader) => Math.abs(x - this.shipX);
    const source =
      Math.random() < 0.35
        ? lowest.reduce((best, next) => (distance(next) < distance(best) ? next : best))
        : lowest[Math.floor(Math.random() * lowest.length)];
    if (!source) return;
    const { x, y, kind } = source;
    this.bombs.push({ x: x + spriteWidth(kind.frames[0]) / 2, y: y + kind.frames[0].length });
  }

  private moveBombs(): void {
    const speed = Math.min(150, 80 + this.wave * 8);
    let hit = false;
    this.bombs = this.bombs.filter((bomb) => {
      bomb.y += speed * TICK;
      const { x, y } = bomb;
      if (y + SHOT_LENGTH > this.shipY + SHIP_H + 4) return false;
      if (this.hitShield(x, y, y + SHOT_LENGTH)) return false;
      if (
        this.safe <= 0 &&
        x > this.shipX + 0.5 &&
        x < this.shipX + SHIP_W - 0.5 &&
        y + SHOT_LENGTH > this.shipY + 2
      ) {
        hit = true;
        return false;
      }
      return true;
    });
    if (!hit) return;
    this.burst(this.shipX + SHIP_W / 2, this.shipY + 3, 18);
    this.lives -= 1;
    this.safe = 2;
    this.bombs = [];
    if (this.lives <= 0) this.over = true;
  }

  /** Bites a rough hole in a shield. Returns whether anything was there to hit. */
  private hitShield(x: number, top: number, bottom: number): boolean {
    for (const shield of this.shields) {
      const column = Math.floor((x - shield.x) / CELL);
      const first = Math.max(0, Math.floor((top - shield.y) / CELL));
      const last = Math.floor((bottom - shield.y) / CELL);
      for (let row = first; row <= last; row += 1) {
        if (!shield.cells[row]?.[column]) continue;
        for (let r = row - 1; r <= row + 1; r += 1) {
          for (let c = column - 1; c <= column + 1; c += 1) {
            const cells = shield.cells[r];
            const center = r === row || c === column;
            if (cells?.[c] && (center || Math.random() < 0.35)) cells[c] = false;
          }
        }
        return true;
      }
    }
    return false;
  }

  /** Clears the shield cells inside a box. */
  private erode(left: number, top: number, right: number, bottom: number): void {
    for (const shield of this.shields) {
      if (bottom <= shield.y) continue;
      shield.cells.forEach((row, r) =>
        row.forEach((_, c) => {
          const x = shield.x + c * CELL;
          const y = shield.y + r * CELL;
          if (x < right && x + CELL > left && y < bottom && y + CELL > top) row[c] = false;
        }),
      );
    }
  }

  private addScore(points: number): void {
    this.score += points;
    if (this.extraLife || this.score < EXTRA_LIFE_AT) return;
    this.extraLife = true;
    this.lives += 1;
  }

  private burst(x: number, y: number, count: number): void {
    if (!this.effects) return;
    for (let index = 0; index < count; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 15 + Math.random() * 45;
      const life = 0.2 + Math.random() * 0.3;
      this.sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life });
    }
  }

  private moveSparks(): void {
    this.sparks = this.sparks.filter((spark) => {
      spark.x += spark.vx * TICK;
      spark.y += spark.vy * TICK;
      spark.life -= TICK;
      return spark.life > 0;
    });
  }
}

/* ---------- View and controls ---------- */

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  if (node instanceof HTMLButtonElement) node.type = 'button';
  return node;
}

function get2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available');
  return context;
}

/** Starts the game in the container and returns the function that removes it. */
function start({ container, onExit, reducedMotion }: GameContext): () => void {
  const canvas = el('canvas');
  const c = get2d(canvas);
  canvas.setAttribute('aria-hidden', 'true');

  const listeners = new AbortController();
  const { signal } = listeners;
  const coarse = matchMedia('(any-pointer: coarse)');
  const short = matchMedia('(max-height: 480px)');

  /* Markup */

  const hud = el('div', 'inv-hud');
  const score = el('span');
  const wave = el('span');
  const lives = el('span');
  const pauseButton = el('button', 'text-button', 'Pause');
  hud.append(score, wave, lives, pauseButton);

  const panel = el('div', 'inv-panel');
  const title = el('p', 'inv-title');
  const note = el('p');
  const action = el('button');
  panel.append(title, note, action);

  const field = el('div', 'inv-field');
  const frame = el('div', 'inv-frame');
  frame.append(canvas, panel);
  field.append(frame);

  const pad = el('div', 'inv-pad');
  const left = el('button', '', '←');
  const right = el('button', '', '→');
  left.setAttribute('aria-label', 'Move left');
  right.setAttribute('aria-label', 'Move right');
  pad.append(left, right);
  const fire = el('button', 'inv-fire', 'Fire');

  const stage = el('div', 'inv-stage');
  stage.append(field, pad, fire);

  const status = el('p', 'visually-hidden');
  status.setAttribute('role', 'status');
  container.append(el('style', '', styles), hud, stage, status);

  /* State */

  let state: State = 'ready';
  let world: World;
  let best = readBest();
  let scale = 1;
  let request = 0;
  let previous = 0;
  let pending = 0;
  const keys = new Set<string>();
  let padMove = 0;
  let padFire = false;

  const setText = (node: HTMLElement, text: string) => {
    if (node.textContent !== text) node.textContent = text;
  };

  function updateHud(): void {
    setText(score, `Score ${world.score}`);
    setText(wave, `Wave ${world.wave}`);
    setText(lives, `Lives ${world.lives}`);
  }

  function showPanel(heading: string, text: string, button: string): void {
    title.textContent = heading;
    note.textContent = text;
    action.textContent = button;
    status.textContent = `${heading}. ${text}`;
    panel.hidden = false;
    pauseButton.hidden = true;
  }

  /* Drawing */

  let colors = {} as Record<Color, string>;

  /** Canvas can't resolve light-dark(), so let an element compute each color. */
  function readColors(): void {
    const probe = el('span');
    container.append(probe);
    const entries = Object.entries(COLORS).map(([name, token]) => {
      probe.style.color = `var(${token})`;
      return [name, getComputedStyle(probe).color];
    });
    probe.remove();
    colors = Object.fromEntries(entries) as Record<Color, string>;
  }

  function rect(x: number, y: number, width: number, height: number): void {
    const size = (value: number) => Math.max(1, Math.round(value * scale));
    c.fillRect(Math.round(x * scale), Math.round(y * scale), size(width), size(height));
  }

  /** Rounds the origin once, so a sprite keeps its shape wherever it is drawn. */
  function sprite(rows: Sprite, x: number, y: number, unit = 1): void {
    const originX = Math.round(x * scale);
    const originY = Math.round(y * scale);
    const edge = (value: number) => Math.round(value * unit * scale);
    rows.forEach((row, r) => {
      for (const run of row.matchAll(/#+/g)) {
        const from = edge(run.index);
        const to = edge(run.index + run[0].length);
        c.fillRect(originX + from, originY + edge(r), to - from, edge(r + 1) - edge(r));
      }
    });
  }

  function draw(): void {
    c.clearRect(0, 0, canvas.width, canvas.height);

    c.fillStyle = colors.faint;
    rect(0, world.shipY + SHIP_H + 4, world.width, 0.5);

    c.fillStyle = colors.muted;
    for (const { x, y, cells } of world.shields) {
      const rows = cells.map((row) => row.map((cell) => (cell ? '#' : '.')).join(''));
      sprite(rows, x, y, CELL);
    }

    c.fillStyle = colors.ink;
    for (const { x, y, kind } of world.invaders) sprite(kind.frames[world.frame], x, y);

    c.fillStyle = colors.accent;
    for (const { x, y } of world.shots) rect(x - 0.5, y, 1, SHOT_LENGTH);
    const spare = Math.min(world.lives - 1, 5);
    for (let index = 0; index < spare; index += 1) {
      rect(MARGIN + index * 9, world.height - 9, 6, 3);
      rect(MARGIN + index * 9 + 2, world.height - 11, 2, 2);
    }
    if (world.lives > 0) {
      // A new ship is protected for a moment: it blinks, or is dimmed with reduced motion.
      const protectedNow = world.safe > 0;
      const blink = protectedNow && !reducedMotion && Math.floor(world.safe * 8) % 2 === 1;
      c.globalAlpha = protectedNow && reducedMotion ? 0.5 : 1;
      if (!blink) sprite(SHIP, world.shipX, world.shipY);
      c.globalAlpha = 1;
    }

    c.fillStyle = colors.warm;
    if (world.bonus) sprite(BONUS, world.bonus.x, BONUS_Y);
    for (const { x, y } of world.bombs) {
      rect(x - 0.5, y, 1, SHOT_LENGTH);
      rect(x - 1.5, y + SHOT_LENGTH - 3, 3, 1);
    }

    c.fillStyle = colors.muted;
    for (const { x, y } of world.sparks) rect(x, y, 1, 1);

    if (state === 'playing' && world.intro > 0) {
      c.fillStyle = colors.ink;
      c.font = `${12 * scale}px 'IBM Plex Mono', ui-monospace, monospace`;
      c.textAlign = 'center';
      c.fillText(`Wave ${world.wave}`, canvas.width / 2, (world.shipY - 36) * scale);
    }
  }

  /* Loop */

  function loop(now: number): void {
    request = requestAnimationFrame(loop);
    // After a stall, carry on from here instead of catching up all at once.
    pending = Math.min(pending + (now - previous) / 1000, 0.1);
    previous = now;
    const has = (...names: string[]) => names.some((name) => keys.has(name));
    const keyMove = Number(has('arrowright', 'd')) - Number(has('arrowleft', 'a'));
    while (pending >= TICK && !world.over) {
      pending -= TICK;
      world.tick(keyMove || padMove, padFire || has(' ', 'arrowup', 'w'));
    }
    if (world.over) finish();
    updateHud();
    draw();
  }

  function release(): void {
    keys.clear();
    padMove = 0;
    padFire = false;
    for (const button of [left, right, fire]) delete button.dataset.held;
  }

  function stop(): void {
    cancelAnimationFrame(request);
    release();
  }

  function play(): void {
    if (state === 'playing') return;
    if (state === 'over') newWorld();
    state = 'playing';
    status.textContent = '';
    panel.hidden = true;
    pauseButton.hidden = false;
    container.focus({ preventScroll: true });
    previous = performance.now();
    pending = 0;
    request = requestAnimationFrame(loop);
  }

  function pause(): void {
    if (state !== 'playing') return;
    stop();
    state = 'paused';
    showPanel('Paused', `Score ${world.score}, wave ${world.wave}`, 'Resume');
    draw();
  }

  /** Saves the score if it is a new best, and returns whether it was. */
  function keepBest(): boolean {
    if (world.score <= best) return false;
    best = world.score;
    saveBest(best);
    return true;
  }

  function finish(): void {
    stop();
    state = 'over';
    const record = keepBest();
    const summary = `Score ${world.score}, wave ${world.wave}`;
    showPanel('Game over', `${summary}. ${record ? 'New best' : `Best ${best}`}`, 'Play again');
  }

  /* Layout */

  const output = container.closest<HTMLElement>('[data-terminal-output]') ?? container;
  const entry = container.parentElement ?? container;

  /** The largest field that fits the terminal without scrolling. */
  function available(): { width: number; height: number } {
    const controlsBelow = coarse.matches && !short.matches;
    stage.dataset.layout = coarse.matches && short.matches ? 'wide' : 'stacked';
    const { paddingTop, paddingBottom } = getComputedStyle(output);
    const inside = output.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
    const around = entry.offsetHeight - stage.offsetHeight;
    const gap = parseFloat(getComputedStyle(stage).rowGap);
    const controls = controlsBelow ? fire.offsetHeight + gap : 0;
    return {
      width: field.clientWidth - 2,
      height: Math.max(130, inside - around - controls - 2),
    };
  }

  /** Shapes the world to the space there is. It then keeps that shape until the next game. */
  function newWorld(): void {
    const { width, height } = available();
    const aspect = width / height;
    const worldWidth = Math.round(clamp(220 * aspect, 208, 320));
    const worldHeight = Math.round(clamp(worldWidth / aspect, 220, 290));
    world = new World(worldWidth, worldHeight, !reducedMotion);
    updateHud();
    fit();
  }

  function fit(): void {
    const { width, height } = available();
    const zoom = Math.min(width / world.width, height / world.height);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(world.width * zoom * ratio);
    canvas.height = Math.round(world.height * zoom * ratio);
    canvas.style.width = `${canvas.width / ratio + 2}px`;
    canvas.style.height = `${canvas.height / ratio + 2}px`;
    scale = zoom * ratio;
    draw();
    output.scrollTop = output.scrollHeight;
  }

  const resize = new ResizeObserver(() => {
    // An on-screen keyboard is often still closing when the game opens.
    if (state === 'ready') newWorld();
    else fit();
  });

  /* Input */

  const GAME_KEYS = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'a', 'd', 'w'];

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const control = target?.closest('button, a, input');
      const key = event.key.toLowerCase();
      const presses = key === ' ' || key === 'enter';
      // Let buttons keep their own keys, such as Enter on Pause or Exit game.
      if (control && presses) return;

      if (key === 'q') {
        event.preventDefault();
        onExit(`Invaders: score ${world.score}, wave ${world.wave}.`);
      } else if (key === 'p') {
        event.preventDefault();
        if (event.repeat) return;
        if (state === 'playing') pause();
        else if (state === 'paused') play();
      } else if (state === 'playing' && GAME_KEYS.includes(key)) {
        event.preventDefault();
        keys.add(key);
      } else if (presses) {
        event.preventDefault();
        // Holding fire as the game ends must not start another one.
        if (!event.repeat) play();
      }
    },
    { signal },
  );
  document.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()), { signal });

  action.addEventListener('click', play, { signal });
  pauseButton.addEventListener(
    'click',
    () => {
      pause();
      container.focus({ preventScroll: true });
    },
    { signal },
  );

  /** Follows one finger on a control until it lifts. */
  function hold(control: HTMLElement, press: (x: number) => void, lift: () => void): void {
    let pointer: number | undefined;
    const end = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      pointer = undefined;
      lift();
    };
    control.addEventListener(
      'pointerdown',
      (event) => {
        event.preventDefault();
        if (pointer !== undefined || state !== 'playing') return;
        pointer = event.pointerId;
        control.setPointerCapture(pointer);
        press(event.clientX);
      },
      { signal },
    );
    control.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerId === pointer && state === 'playing') press(event.clientX);
      },
      { signal },
    );
    control.addEventListener('pointerup', end, { signal });
    control.addEventListener('pointercancel', end, { signal });
    control.addEventListener('lostpointercapture', end, { signal });
    control.addEventListener('contextmenu', (event) => event.preventDefault(), { signal });
  }

  // The arrows act as one pad, so a thumb can slide from one to the other.
  const steer = (move: number) => {
    padMove = move;
    left.toggleAttribute('data-held', move < 0);
    right.toggleAttribute('data-held', move > 0);
  };
  hold(
    pad,
    (x) => {
      const box = pad.getBoundingClientRect();
      steer(x < box.left + box.width / 2 ? -1 : 1);
    },
    () => steer(0),
  );
  const shoot = (on: boolean) => {
    padFire = on;
    fire.toggleAttribute('data-held', on);
  };
  hold(
    fire,
    () => shoot(true),
    () => shoot(false),
  );

  // A keyboard or screen reader presses a control with a click, which gives a short press.
  let pulse: number | undefined;
  const press = (control: HTMLElement, on: () => void, off: () => void) =>
    control.addEventListener(
      'click',
      (event) => {
        // Pointer clicks have a count, and hold() has already handled them.
        if (event.detail > 0 || state !== 'playing') return;
        clearTimeout(pulse);
        release();
        on();
        pulse = window.setTimeout(off, 150);
      },
      { signal },
    );
  press(left, () => steer(-1), () => steer(0));
  press(right, () => steer(1), () => steer(0));
  press(fire, () => shoot(true), () => shoot(false));

  /* Changes around the game */

  const recolor = () => {
    readColors();
    draw();
  };
  document.addEventListener('themechange', recolor, { signal });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolor, { signal });
  document.addEventListener('visibilitychange', () => document.hidden && pause(), { signal });
  window.addEventListener('blur', pause, { signal });

  readColors();
  showPanel(
    'Invaders',
    coarse.matches
      ? 'Hold the arrows to move and Fire to shoot.'
      : '← → to move, space to fire. P pauses, Q quits.',
    'Start',
  );
  newWorld();
  resize.observe(output);

  return () => {
    // Covers every way out mid-game: Q, Exit game, and closing the terminal.
    keepBest();
    stop();
    clearTimeout(pulse);
    listeners.abort();
    resize.disconnect();
    container.replaceChildren();
  };
}

let cleanup: (() => void) | undefined;

const invaders: GameModule = {
  id: 'invaders',
  title: 'Invaders',
  mount(context) {
    cleanup?.();
    cleanup = start(context);
  },
  destroy() {
    cleanup?.();
    cleanup = undefined;
  },
};

export default invaders;
