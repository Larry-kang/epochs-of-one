import './ui/style.css';
import './ui/a11y.css';
import './ui/pixel-icons.css';
import './ui/pixel.css';
import { start, showUpdatePrompt } from './ui/app.ts';
import { watchForUpdate } from './ui/update.ts';
import { initSkinSwitch } from './ui/logic/skin.ts';

const el = document.getElementById('app');
if (el) void start(el);
initSkinSwitch();
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').then((reg) => watchForUpdate(reg, navigator.serviceWorker, (w) => showUpdatePrompt(w))).catch(() => {});
  });
}
