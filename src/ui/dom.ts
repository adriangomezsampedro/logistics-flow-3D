type Child = Node | string | null;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<
  Omit<HTMLElementTagNameMap[K], 'style' | 'children'>
> & { attrs?: Record<string, string> };

/** Creates an element. Text is always inserted as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props<K> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const { attrs, ...rest } = props;
  const element = Object.assign(document.createElement(tag), rest);
  for (const [name, value] of Object.entries(attrs ?? {})) element.setAttribute(name, value);
  element.append(...children.filter((child) => child !== null));
  return element;
}

export function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** Horizontal bar from 0 to 1, with an optional threshold mark. */
export function createBar(className: string, threshold?: number) {
  const fill = h('span', { className: 'bar-fill' });
  const track = h('span', { className: 'bar-track' }, fill);
  const element = h('span', { className: `bar ${className}`, attrs: { 'aria-hidden': 'true' } }, track);
  if (threshold !== undefined) {
    const mark = h('span', { className: 'bar-mark' });
    mark.style.left = `${100 * threshold}%`;
    element.append(mark);
  }
  return {
    element,
    set(share: number) {
      fill.style.transform = `translateX(${100 * (Math.min(1, Math.max(0, share)) - 1)}%)`;
    },
  };
}
