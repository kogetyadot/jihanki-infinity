import './styles.css';
import { GameApp } from './game/GameApp';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const uiRoot = document.getElementById('ui-root') as HTMLElement | null;

if (!canvas || !uiRoot) {
  throw new Error('Missing #game-canvas or #ui-root mount element');
}

const app = new GameApp(canvas, uiRoot);
app.start();

window.addEventListener('beforeunload', () => {
  app.dispose();
});
