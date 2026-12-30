import { getTheme, onSystemChange, setPreference, systemTheme } from './theme';

/* ---------- Theme toggle: system, or the opposite of system ---------- */

const toggle = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');

const opposite = () => (getTheme() === 'dark' ? 'light' : 'dark');

function syncToggle(): void {
  if (!toggle) return;
  const label = `Switch to ${opposite()} theme`;
  toggle.dataset.theme = getTheme();
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
}

toggle?.addEventListener('click', () => {
  // Going back to the system's own theme clears the override, so it follows the system again.
  const next = opposite();
  setPreference(next === systemTheme() ? 'system' : next);
});
document.addEventListener('themechange', syncToggle);
onSystemChange(syncToggle);
syncToggle();

/* ---------- Copy link ---------- */

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-link]')) {
  const label = button.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copyLink ?? location.href);
      button.textContent = 'Link copied';
    } catch {
      button.textContent = 'Copy failed';
    }
    setTimeout(() => (button.textContent = label), 2000);
  });
}

/* ---------- Terminal: nothing is fetched until the first open ---------- */

const dialog = document.querySelector<HTMLDialogElement>('#terminal');

if (dialog) {
  let mounted = false;

  const open = async () => {
    if (dialog.open) return;
    dialog.showModal();
    if (mounted) {
      dialog.dispatchEvent(new CustomEvent('terminal:open'));
      return;
    }
    mounted = true;
    try {
      const { mountTerminal } = await import('./terminal');
      mountTerminal(dialog);
    } catch {
      // Most likely offline. Let the next open try again.
      mounted = false;
      dialog.close();
    }
  };

  for (const trigger of document.querySelectorAll('[data-terminal-open]')) {
    trigger.addEventListener('click', open);
  }
  for (const close of dialog.querySelectorAll('[data-terminal-close]')) {
    close.addEventListener('click', () => dialog.close());
  }

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.altKey || dialog.open) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]')) return;
    const backtick = event.key === '`' && !event.metaKey && !event.ctrlKey;
    const commandK = event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey);
    if (!backtick && !commandK) return;
    event.preventDefault();
    open();
  });

  // A press outside closes the terminal. This doesn't use closedby="any", because Safari only
  // supports it from 27.3. Close only when the press starts and ends outside.
  const outside = ({ clientX: x, clientY: y }: MouseEvent | Touch) => {
    const box = dialog.getBoundingClientRect();
    return x < box.left || x > box.right || y < box.top || y > box.bottom;
  };
  let pressedOutside = false;
  const listen = { capture: true };
  // Listen on the document, in case a touch on the backdrop is not sent to the dialog.
  document.addEventListener(
    'pointerdown',
    (event) => {
      pressedOutside = dialog.open && event.isPrimary && event.button === 0 && outside(event);
    },
    listen,
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      pressedOutside &&= outside(event);
    },
    listen,
  );
  document.addEventListener('pointercancel', () => (pressedOutside = false), listen);
  // iOS may move a tap's click to a nearby element, so close when the finger lifts instead.
  // Canceling the touch drops that click, or it would activate the link underneath.
  document.addEventListener(
    'touchend',
    (event) => {
      const [touch] = event.changedTouches;
      if (!pressedOutside || !dialog.open || !touch || !outside(touch)) return;
      pressedOutside = false;
      if (!event.cancelable) return;
      event.preventDefault();
      dialog.close();
    },
    { capture: true, passive: false },
  );
  // With a mouse, wait for the click for the same reason.
  dialog.addEventListener('click', (event) => {
    if (pressedOutside && event.target === dialog) dialog.close();
    pressedOutside = false;
  });
}
