/**
 * Content Hub External component entry.
 *
 * Content Hub calls createExternalRoot(container, clientBuilder) once and then render(context)
 * whenever the page re-renders. context.config is the JSON from the component's Configuration.
 */
import { createRoot, type Root } from 'react-dom/client';
import { ChApi, clientGetter, fetchGetter, type Getter } from './core/api';
import { DEFAULT_CONFIG, mergeConfig } from './core/config';
import { App } from './ui/App';
import css from './ui/styles.css?inline';

interface ExternalContext {
  config?: Record<string, unknown>;
  options?: { entityId?: number };
  entity?: { id?: number } | null;
  client?: unknown;
}

function getterFor(clientBuilder?: (ctor?: unknown) => unknown): Getter {
  const sameOrigin = fetchGetter('');
  let sdk: Getter | null = null;
  try {
    sdk = clientBuilder ? clientGetter(clientBuilder()) : null;
  } catch {
    sdk = null;
  }
  // Same-origin fetch uses the signed-in session. Fall back to the SDK client if it is refused.
  return async (path) => {
    try {
      return await sameOrigin(path);
    } catch (e) {
      if (sdk) return sdk(path);
      throw e;
    }
  };
}

export default function createExternalRoot(container: HTMLElement, clientBuilder?: (ctor?: unknown) => unknown) {
  const style = document.createElement('style');
  style.textContent = css;
  container.appendChild(style);
  const mount = document.createElement('div');
  container.appendChild(mount);
  const root: Root = createRoot(mount);
  const api = new ChApi(getterFor(clientBuilder));
  let lastKey = '';

  return {
    render(context: ExternalContext) {
      const cfg = mergeConfig(DEFAULT_CONFIG, context?.config ?? {});
      const entityId = context?.options?.entityId ?? context?.entity?.id ?? undefined;
      const key = JSON.stringify(context?.config ?? {}) + ':' + entityId;
      if (key === lastKey) return;
      lastKey = key;
      root.render(<App cfg={cfg} api={api} entityId={entityId} height={(cfg as { height?: string }).height} />);
    },
    unmount() {
      root.unmount();
      container.innerHTML = '';
    },
  };
}

export { createExternalRoot };
