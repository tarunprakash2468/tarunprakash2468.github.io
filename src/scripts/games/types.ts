export interface GameContext {
  container: HTMLElement;
  onExit: (message?: string) => void;
  reducedMotion: boolean;
  getTheme: () => 'light' | 'dark';
}

export interface GameModule {
  id: 'rocket' | 'rover' | 'invaders';
  title: string;
  mount(ctx: GameContext): void | Promise<void>;
  destroy(): void;
}
