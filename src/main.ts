import '@fontsource/im-fell-double-pica/400.css';
import '@fontsource/im-fell-double-pica/400-italic.css';
import '@fontsource/alegreya/400.css';
import '@fontsource/alegreya/400-italic.css';
import '@fontsource/alegreya/700.css';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import '@fontsource/martian-mono/400.css';
import './styles/base.css';
import './styles/screens.css';
import './styles/field.css';
import './styles/lab.css';
import './styles/paper.css';
import { BRAND } from './config/branding';
import { h } from './core/dom';
import { Game } from './game/game';

document.title = BRAND.title;
const root = document.getElementById('ui')!;

function fail(title: string, text: string): void {
  root.replaceChildren(h('div', { class: 'loading' }, h('h1', null, title), h('p', null, text)));
}

try {
  const game = new Game(document.getElementById('view') as HTMLCanvasElement, root);
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    game.s.engine.render(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { game });
  game.boot().catch((e: unknown) => {
    console.error(e);
    fail('Something went wrong', 'The place could not be built. Reload the page, or lower the graphics quality in Settings.');
  });
} catch (e) {
  console.error(e);
  fail('This browser cannot show the game', 'It needs WebGL 2. Try a recent version of Chrome, Edge, Firefox or Safari, with hardware acceleration turned on.');
}
