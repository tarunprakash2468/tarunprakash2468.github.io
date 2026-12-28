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

  // Safari has no closedby yet. Close only when the press starts and ends outside.
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = ({ clientX: x, clientY: y }: MouseEvent) => {
      const box = dialog.getBoundingClientRect();
      return x < box.left || x > box.right || y < box.top || y > box.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (event) => (pressedOutside = outside(event)));
    // Wait for click, not pointerup, or a tap also activates the link underneath.
    dialog.addEventListener('click', (event) => {
      if (pressedOutside && event.target === dialog && outside(event)) dialog.close();
      pressedOutside = false;
    });
  }
}
