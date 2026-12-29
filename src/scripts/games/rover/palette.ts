import {
  Color,
  DoubleSide,
  LineBasicMaterial,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Material,
} from 'three';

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
  /** The same colors for 2D drawing. */
  css = { sky: '', line: '', ink: '', muted: '', accent: '', warm: '' };
  readonly contour = { value: new Color() };
  readonly ground = new MeshLambertMaterial();
  readonly paper = new MeshLambertMaterial({ flatShading: true });
  readonly shade = new MeshLambertMaterial({ flatShading: true });
  readonly dark = new MeshLambertMaterial({ flatShading: true });
  readonly accent = new MeshLambertMaterial({ flatShading: true });
  readonly warm = new MeshLambertMaterial({ flatShading: true });
  /** Purdue's old gold, for the locomotive. The same in both themes. */
  readonly gold = new MeshLambertMaterial({ flatShading: true, color: 0xceb888 });
  readonly rock = new MeshLambertMaterial({ flatShading: true });
  readonly edge = new LineBasicMaterial({ transparent: true, opacity: 0.75 });
  readonly track = new MeshLambertMaterial({ transparent: true, opacity: 0.35, depthWrite: false });
  /** Beams and dust, seen through and unlit. */
  readonly beam = new MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false });
  readonly dust = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    side: DoubleSide,
  });

  constructor(private readonly root: HTMLElement) {
    this.refresh();
  }

  refresh(): void {
    const color = readTokens(this.root);
    const dark = color['--bg'].getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
    this.sky.copy(color['--bg']);
    this.css = {
      sky: color['--bg'].getStyle(),
      line: color['--border-strong'].getStyle(),
      ink: color['--ink'].getStyle(),
      muted: color['--muted'].getStyle(),
      accent: color['--accent'].getStyle(),
      warm: color['--accent-warm'].getStyle(),
    };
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
    this.beam.color.copy(color['--accent-warm']);
    this.dust.color.copy(color['--muted']);
  }

  dispose(): void {
    for (const value of Object.values(this) as unknown[]) {
      if (value && typeof value === 'object' && 'isMaterial' in value) (value as Material).dispose();
    }
  }
}
