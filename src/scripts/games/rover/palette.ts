import { Color, LineBasicMaterial, MeshLambertMaterial, type Material } from 'three';

const tokens = [
  '--bg',
  '--bg-subtle',
  '--border-strong',
  '--ink',
  '--muted',
  '--accent',
  '--accent-warm',
] as const;
type Token = (typeof tokens)[number];

/** Site color tokens use light-dark(), so read them back through a real property. */
function readTokens(root: HTMLElement): Record<Token, Color> {
  const probe = document.createElement('span');
  probe.hidden = true;
  root.append(probe);
  const entries = tokens.map((token) => {
    probe.style.color = `var(${token})`;
    return [token, new Color(getComputedStyle(probe).color)] as const;
  });
  probe.remove();
  return Object.fromEntries(entries) as Record<Token, Color>;
}

/** The materials every model shares, colored from the site's theme. */
export class Palette {
  readonly sky = new Color();
  readonly contour = { value: new Color() };
  readonly ground = new MeshLambertMaterial();
  readonly paper = new MeshLambertMaterial({ flatShading: true });
  readonly shade = new MeshLambertMaterial({ flatShading: true });
  readonly dark = new MeshLambertMaterial({ flatShading: true });
  readonly accent = new MeshLambertMaterial({ flatShading: true });
  readonly warm = new MeshLambertMaterial({ flatShading: true });
  readonly rock = new MeshLambertMaterial({ flatShading: true });
  readonly edge = new LineBasicMaterial({ transparent: true, opacity: 0.75 });
  readonly track = new MeshLambertMaterial({ transparent: true, opacity: 0.35, depthWrite: false });

  constructor(private readonly root: HTMLElement) {
    this.refresh();
  }

  refresh(): void {
    const color = readTokens(this.root);
    const dark = color['--bg'].getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
    this.sky.copy(color['--bg']);
    this.contour.value.copy(color['--muted']);
    this.ground.color.copy(color[dark ? '--border-strong' : '--bg-subtle']);
    if (dark) this.ground.color.lerp(color['--bg'], 0.45);
    this.paper.color.copy(color[dark ? '--muted' : '--bg']);
    this.shade.color.copy(color['--border-strong']);
    this.dark.color.copy(dark ? color['--bg-subtle'] : color['--ink']).lerp(color['--muted'], 0.2);
    this.accent.color.copy(color['--accent']);
    this.warm.color.copy(color['--accent-warm']);
    this.rock.color.copy(color['--border-strong']);
    if (!dark) this.rock.color.lerp(color['--bg'], 0.35);
    this.edge.color.copy(color[dark ? '--bg' : '--ink']);
    this.track.color.copy(color['--muted']);
  }

  dispose(): void {
    for (const value of Object.values(this) as unknown[]) {
      if (value && typeof value === 'object' && 'isMaterial' in value) (value as Material).dispose();
    }
  }
}
