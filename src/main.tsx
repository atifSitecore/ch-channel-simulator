/**
 * Local development and standalone use. Vite proxies /api to the Content Hub instance in .env.local.
 * Pick a preset with ?preset=ooredoo (files in /presets).
 */
import { createRoot } from 'react-dom/client';
import { ChApi, fetchGetter } from './core/api';
import { DEFAULT_CONFIG, mergeConfig } from './core/config';
import { App } from './ui/App';
import './ui/styles.css';

const presets = import.meta.glob('../presets/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const name = new URLSearchParams(location.search).get('preset') ?? 'default';
const preset = presets[`../presets/${name}.json`] ?? {};
const cfg = mergeConfig(DEFAULT_CONFIG, preset);
document.title = cfg.title;
createRoot(document.getElementById('root')!).render(
  <div style={{ padding: 16 }}>
    <App cfg={cfg} api={new ChApi(fetchGetter(''))} height="calc(100vh - 32px)" />
  </div>,
);
