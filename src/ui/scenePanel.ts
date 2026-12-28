import type { Resource } from '../analysis/bottleneck.ts';
import type { CompanyConfig } from '../config/types.ts';
import type { FrameInput, Palette, SceneTexts, SceneView } from '../scene/view.ts';
import { h } from './dom.ts';
import { capitalise, count, resourceTerm } from './texts.ts';

function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) => style.getPropertyValue(`--${name}`).trim();
  return {
    page: color('page'),
    surface: color('surface'),
    raised: color('raised'),
    line: color('line'),
    ink: color('ink'),
    inkSoft: color('ink-soft'),
    accent: color('accent'),
    loading: color('loading'),
    warning: color('warning'),
    critical: color('critical'),
  };
}

export interface ScenePanel {
  element: HTMLElement;
  frame(input: FrameInput): void;
  destroy(): void;
}

/** Frame, buttons and legend of the 3D view. Three.js is loaded after the rest of the page. */
export function createScenePanel(config: CompanyConfig): ScenePanel {
  const { unit, vehicle, destination } = config.terms;
  const limiting = (resource: Resource) =>
    `⚠ ${capitalise(resourceTerm(config, resource).plural)} limit the flow`;
  const texts: SceneTexts = {
    dock: (id) => `Dock ${id + 1}`,
    waiting: (units) => `${count(units, unit)} waiting`,
    limiting: { docks: limiting('docks'), trucks: limiting('trucks') },
  };

  let view: SceneView | null = null;
  let destroyed = false;

  const message = h('p', { className: 'scene-message', textContent: 'Loading 3D view…' });
  const canvas = h(
    'div',
    {
      className: 'scene-canvas',
      attrs: {
        role: 'img',
        'aria-label': `3D view of the depot. The lists of docks and ${vehicle.plural} below show the same information as text.`,
      },
    },
    message,
  );
  const button = (label: string, text: string, action: (view: SceneView) => void) => {
    const element = h('button', { type: 'button', textContent: text, attrs: { 'aria-label': label } });
    element.addEventListener('click', () => view && action(view));
    return element;
  };
  const buttons = h(
    'div',
    { className: 'scene-buttons', hidden: true },
    button('Zoom in', '+', (v) => v.zoom(0.8)),
    button('Zoom out', '−', (v) => v.zoom(1.25)),
    button('Reset view', 'Reset view', (v) => v.resetView()),
  );
  const key = (state: string, text: string) =>
    h('li', {}, h('i', { attrs: { 'data-state': state } }), text);

  const load = async () => {
    try {
      const { SceneView } = await import('../scene/view.ts');
      if (destroyed) return;
      view = new SceneView(canvas, readPalette(), texts);
      message.remove();
      buttons.hidden = false;
    } catch (error) {
      console.warn('3D view not available', error);
      message.textContent = '3D view not available in this browser. The lists below show the same information.';
    }
  };
  void load();

  return {
    element: h(
      'section',
      { className: 'card scene', attrs: { 'aria-label': '3D view' } },
      h('div', { className: 'scene-frame' }, canvas, buttons),
      h(
        'ul',
        { className: 'legend' },
        key('idle', 'Available'),
        key('waiting', 'Waiting for a dock'),
        key('loading', 'Loading'),
        key('on_route', 'On route'),
        key('unit', capitalise(unit.plural)),
        key('destination', capitalise(destination.plural)),
      ),
    ),
    frame: (input) => view?.frame(input),
    destroy() {
      destroyed = true;
      view?.destroy();
      view = null;
    },
  };
}
