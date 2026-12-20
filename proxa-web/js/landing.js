// Landing page: icons and the theme button.
import { hydrateIcons, icon } from './icons.js';
hydrateIcons();
const b = document.getElementById('theme');
const set = t => { document.documentElement.dataset.theme = t; localStorage.setItem('proxa-theme', t); b.innerHTML = icon(t === 'dark' ? 'sun' : 'moon'); };
set(document.documentElement.dataset.theme);
b.onclick = () => set(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
