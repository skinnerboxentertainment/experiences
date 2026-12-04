import { formatNumber, type Hud } from './hud.js';
import { versionLine, type GameFlow } from './flow.js';

/** When the site was built; set by vite.config.ts, missing in the dev server and tests. */
const BUILT_AT = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : undefined;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

/** Draws a `GameFlow`: the title, pause and game-over screens, and the score readout. */
export class FlowView {
  readonly root: HTMLElement;
  private readonly heading = el('h1', 'xp-flow-title');
  private readonly lines = el('p', 'xp-flow-lines');
  private readonly button = el('button', 'xp-button xp-flow-button');
  private readonly version = el('p', 'xp-flow-version');
  private readonly flow: GameFlow;

  constructor(flow: GameFlow, hud: Hud) {
    this.flow = flow;
    this.root = el('div', 'xp-flow');
    this.button.type = 'button';
    this.button.addEventListener('click', () => {
      flow.confirm();
    });
    const card = el('div', 'xp-flow-card');
    card.append(this.heading, this.lines, this.button, this.version);
    this.root.append(card);

    const score = flow.config.score === false ? null : hud.stat('Score');
    const render = (): void => {
      score?.set(flow.score);
      this.render();
    };
    flow.onChange(render);
    render();
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  private render(): void {
    const { flow } = this;
    const { config } = flow;
    this.root.hidden = flow.state === 'playing';
    const lines: string[] = [];
    switch (flow.state) {
      case 'title':
        this.heading.textContent = config.title;
        if (config.hint) lines.push(config.hint);
        if (config.score !== false && flow.best !== null) lines.push(`Best ${formatNumber(flow.best)}`);
        this.button.textContent = 'Tap to play';
        break;
      case 'paused':
        this.heading.textContent = 'Paused';
        this.button.textContent = 'Resume';
        break;
      case 'over':
        this.heading.textContent = 'Game over';
        if (config.score !== false) {
          lines.push(`Score ${formatNumber(flow.score)}`);
          lines.push(flow.isNewBest ? 'New best!' : `Best ${formatNumber(flow.best ?? flow.score)}`);
        }
        this.button.textContent = 'Play again';
        break;
      case 'playing':
        break;
    }
    this.lines.textContent = lines.join('\n');
    const showVersion = flow.state === 'title' || flow.state === 'paused';
    this.version.textContent = showVersion ? versionLine(config.version, BUILT_AT) || 'dev build' : '';
  }
}
