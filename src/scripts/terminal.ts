import type { TerminalData } from '../data/terminal';
import type { GameModule } from './games/types';
import { getPreference, getTheme, setPreference, type ThemePreference } from './theme';

/* ---------- DOM helpers ---------- */

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

const line = (text: string) => el('p', '', text);
const detail = (...parts: (string | undefined)[]) =>
  el('span', 'term-detail', parts.filter(Boolean).join(' · '));

function list(label: string, items: HTMLLIElement[]): HTMLUListElement {
  const ul = el('ul', '', ...items);
  ul.setAttribute('role', 'list');
  ul.setAttribute('aria-label', label);
  return ul;
}

function link(text: string, url: string): HTMLAnchorElement {
  const a = el('a', '', text);
  a.href = url;
  if (a.origin !== location.origin) {
    a.target = '_blank';
    a.rel = 'noopener';
    const arrow = el('span', 'arrow', '\u00a0↗\ufe0e');
    arrow.setAttribute('aria-hidden', 'true');
    a.append(arrow, el('span', 'visually-hidden', ' (opens in a new tab)'));
  }
  return a;
}

/* ---------- Data ---------- */

let dataRequest: Promise<TerminalData> | undefined;

/** Fetched on first use, then shared. A failed request can be tried again. */
function getData(): Promise<TerminalData> {
  dataRequest ??= fetch('/terminal.json')
    .then((response) => {
      if (!response.ok) throw new Error(`terminal.json returned ${response.status}`);
      return response.json() as Promise<TerminalData>;
    })
    .catch((error: unknown) => {
      dataRequest = undefined;
      throw error;
    });
  return dataRequest;
}

/* ---------- Games ---------- */

type GameId = GameModule['id'];

interface GameSlot {
  title: string;
  description: string;
  load?: () => Promise<{ default: GameModule }>;
}

// To enable a game, add its loader to the slot: load: () => import('./games/rocket')
const games: Record<GameId, GameSlot> = {
  rocket: {
    title: 'Rocket',
    description: 'Fly a two-stage rocket to orbit',
    load: () => import('./games/rocket'),
  },
  rover: {
    title: 'Rover',
    description: 'Find the mementos before the battery dies',
    load: () => import('./games/rover'),
  },
  invaders: {
    title: 'Invaders',
    description: 'Play an arcade game',
    load: () => import('./games/invaders'),
  },
};

/* ---------- Terminal ---------- */

type Print = (...nodes: Node[]) => void;

interface Command {
  usage?: string;
  description: string;
  run: (args: string[], print: Print) => void | Promise<void>;
}

type CommandName =
  | 'help'
  | 'about'
  | 'career'
  | 'writing'
  | 'media'
  | 'theme'
  | GameId
  | 'clear'
  | 'exit';

const isPreference = (value: string): value is ThemePreference =>
  value === 'light' || value === 'dark' || value === 'system';

function required<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector<T>(selector);
  if (!node) throw new Error(`Terminal markup is missing ${selector}`);
  return node;
}

export function mountTerminal(dialog: HTMLDialogElement): void {
  const output = required<HTMLElement>(dialog, '[data-terminal-output]');
  const form = required<HTMLFormElement>(dialog, '[data-terminal-form]');
  const input = required<HTMLInputElement>(dialog, '[data-terminal-input]');
  const submit = required<HTMLButtonElement>(dialog, '[data-terminal-submit]');

  /** Shows the end of a short entry, or the start of one taller than the output. */
  const reveal = (entry: HTMLElement) => {
    if (entry.isConnected) output.scrollTop = entry.offsetTop - 16;
  };

  /** Wraps a command that needs terminal.json. */
  const withData =
    (render: (data: TerminalData) => Node[]): Command['run'] =>
    async (_args, print) => {
      let data: TerminalData;
      try {
        data = await getData();
      } catch {
        print(line('The site data could not be loaded. Check your connection and try again.'));
        return;
      }
      print(...render(data));
    };

  /* Games */

  let endGame: ((message?: string) => void) | undefined;

  async function runGame(id: GameId, print: Print): Promise<void> {
    const { title, load } = games[id];
    if (!load) {
      print(line(`${title}: Module queued for Phase 2`));
      return;
    }

    const container = el('div', 'term-game');
    container.tabIndex = -1;
    container.setAttribute('role', 'group');
    container.setAttribute('aria-label', title);
    container.setAttribute('aria-live', 'off');
    const quit = el('button', 'text-button', 'Exit game');
    quit.type = 'button';

    let game: GameModule | undefined;
    let ended = false;
    const end = (message?: string) => {
      if (ended) return;
      ended = true;
      endGame = undefined;
      game?.destroy();
      container.remove();
      quit.remove();
      form.hidden = false;
      if (message) print(line(message));
      if (dialog.open) input.focus();
    };
    endGame = end;
    quit.addEventListener('click', () => end());

    print(container, quit);
    container.focus();
    form.hidden = true;

    try {
      const module = (await load()).default;
      if (ended) return;
      game = module;
      await module.mount({
        container,
        onExit: end,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        getTheme,
      });
      // The game ended while an async mount was still setting up, so clean up what it added.
      if (ended && !endGame) module.destroy();
    } catch {
      end(`${title} could not be started.`);
    }
  }

  const gameCommand = (id: GameId): Command => ({
    description: games[id].description,
    run: (_args, print) => runGame(id, print),
  });

  /* Commands */

  const commands: Record<CommandName, Command> = {
    help: {
      description: 'List the commands',
      run: (_args, print) => {
        const rows = Object.entries(commands).flatMap(([name, { usage, description }]) => [
          el('dt', '', name),
          el('dd', '', description, ...(usage ? [detail(usage)] : [])),
        ]);
        print(el('dl', 'term-commands', ...rows));
      },
    },
    about: {
      description: 'Read a short bio',
      run: withData(({ about }) => [...about.bio, about.focus].map(line)),
    },
    career: {
      description: 'List roles and education',
      run: withData(({ career }) =>
        career
          .filter(({ entries }) => entries.length > 0)
          .flatMap(({ heading, entries }) => [
            el('p', 'term-heading', heading),
            list(
              heading,
              entries.map(({ dates, role, org, note }) =>
                el('li', '', `${role}, ${org}`, detail(dates, note)),
              ),
            ),
          ]),
      ),
    },
    media: {
      description: 'List press, video, and recognition',
      run: withData(({ media }) => [
        list(
          'Media',
          media.map(({ title, venue, category, date, url }) =>
            el('li', '', link(title, url), detail(venue, category, date)),
          ),
        ),
      ]),
    },
    writing: {
      description: 'List essays',
      run: withData(({ writing }) => [
        list(
          'Writing',
          writing.map(({ title, date, url }) => el('li', '', link(title, url), detail(date))),
        ),
      ]),
    },
    theme: {
      usage: 'theme light|dark|system',
      description: 'Show or change the color theme',
      run: ([value], print) => {
        if (value === undefined) {
          print(line(`The theme is set to ${getPreference()}.`));
          print(line('Usage: theme light|dark|system'));
        } else if (isPreference(value)) {
          setPreference(value);
          print(line(`The theme is now set to ${value}.`));
        } else {
          print(line(`Unknown theme: ${value}. Usage: theme light|dark|system`));
        }
      },
    },
    rocket: gameCommand('rocket'),
    rover: gameCommand('rover'),
    invaders: gameCommand('invaders'),
    clear: {
      description: 'Clear the output',
      run: () => output.replaceChildren(),
    },
    exit: {
      description: 'Close the terminal',
      run: () => dialog.close(),
    },
  };

  const isCommand = (name: string): name is CommandName => Object.hasOwn(commands, name);

  async function execute(text: string): Promise<void> {
    const [name = '', ...args] = text.toLowerCase().split(/\s+/);
    // Each command prints into its own entry, so slow answers stay under their command.
    const entry = el('div', 'term-entry', el('p', 'term-echo', `> ${text}`));
    output.append(entry);
    reveal(entry);
    const print: Print = (...nodes) => {
      entry.append(...nodes);
      reveal(entry);
    };

    if (isCommand(name)) await commands[name].run(args, print);
    else print(line(`Unknown command: ${name}. Type help to see the commands.`));
  }

  /* Input */

  const history: string[] = [];
  let position = 0;
  let draft = '';

  function recall(step: -1 | 1): void {
    const next = position + step;
    if (next < 0 || next > history.length) return;
    if (position === history.length) draft = input.value;
    position = next;
    input.value = history[position] ?? draft;
    input.setSelectionRange(input.value.length, input.value.length);
  }

  /** Returns false when there is nothing to complete, so Tab moves focus as usual. */
  function complete(): boolean {
    const typed = input.value.trim().toLowerCase();
    if (!typed) return false;
    const matches = Object.keys(commands).filter((name) => name.startsWith(typed));
    const [match] = matches;
    if (match === undefined || matches.length > 1 || match === typed) return false;
    input.value = match;
    return true;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    input.value = '';
    draft = '';
    if (text && text !== history.at(-1)) history.push(text);
    position = history.length;
    if (text) void execute(text);
  });

  input.addEventListener('keydown', (event) => {
    if (event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      recall(event.key === 'ArrowUp' ? -1 : 1);
    } else if (event.key === 'Tab' && complete()) {
      event.preventDefault();
    }
  });

  /* Dialog */

  // dvh ignores the on-screen keyboard, so fit the dialog to the visual viewport.
  const viewport = window.visualViewport;
  const fitViewport = () => {
    if (!viewport || !dialog.open) return;
    if (viewport.scale > 1.01) {
      // Pinch zoom also shrinks the visual viewport. Leave the layout alone then.
      dialog.style.removeProperty('--vv-height');
      dialog.style.removeProperty('--vv-top');
      return;
    }
    dialog.style.setProperty('--vv-height', `${viewport.height}px`);
    dialog.style.setProperty('--vv-top', `${viewport.offsetTop}px`);
  };
  viewport?.addEventListener('resize', fitViewport);
  viewport?.addEventListener('scroll', fitViewport);

  const focusPrompt = () => {
    fitViewport();
    input.focus();
  };

  dialog.addEventListener('close', () => endGame?.());
  dialog.addEventListener('terminal:open', focusPrompt);

  submit.disabled = false;
  output.replaceChildren(line('Type help to see the commands.'));
  // The dialog may already be closed if the script was slow to arrive.
  if (dialog.open) focusPrompt();
}
