import type { CompanyConfig } from '../config/types.ts';
import type { SimParams } from '../sim/types.ts';
import { h, setText } from './dom.ts';
import { SPEEDS, type Playback } from './playback.ts';
import { capitalise, count, formatNumber } from './texts.ts';

export interface Range {
  min: number;
  max: number;
  step: number;
}

/** Whole numbers from 1 to about twice the base value, within the limits of the file format. */
export const resourceRange = (base: number, limit: number): Range => ({
  min: 1,
  max: Math.min(limit, Math.max(2 * base, base + 3)),
  step: 1,
});

/** From nearly zero to twice the base value. The base is always one of the steps. */
export function demandRange(base: number): Range {
  const magnitude = 10 ** Math.floor(Math.log10(base / 20));
  const step = [5, 2, 1].map((x) => x * magnitude).find((x) => x <= (base / 20) * 1.0001)!;
  const below = Math.max(0, Math.ceil(base / step - 1.0001));
  const tidy = (x: number) => Number(x.toPrecision(10));
  return { min: tidy(base - below * step), max: tidy(2 * base), step: tidy(step) };
}

/** Docks, vehicles and demand. Changes apply to the whole run. */
export function createControls(
  config: CompanyConfig,
  base: SimParams,
  onChange: (params: SimParams) => void,
): HTMLElement {
  const { unit, vehicle } = config.terms;
  let params = base;

  const fields = [
    { key: 'docks', label: 'Docks', range: resourceRange(base.docks, 12), show: formatNumber },
    {
      key: 'trucks',
      label: capitalise(vehicle.plural),
      range: resourceRange(base.trucks, 30),
      show: formatNumber,
    },
    {
      key: 'ratePerHour',
      label: 'Demand',
      range: demandRange(base.ratePerHour),
      show: (value: number) => `${count(value, unit)}/h`,
    },
  ] as const;

  const reset = h('button', { type: 'button', textContent: 'Back to base values', disabled: true });
  const rows = fields.map(({ key, label, range, show }) => {
    const output = h('output', { textContent: show(base[key]) });
    const input = h('input', { type: 'range', attrs: { 'aria-label': label } });
    // min, max and step must be set before the value.
    Object.assign(input, { min: `${range.min}`, max: `${range.max}`, step: `${range.step}` });
    const sync = () => {
      input.value = `${params[key]}`;
      setText(output, show(params[key]));
      input.setAttribute('aria-valuetext', show(params[key]));
      reset.disabled = fields.every((field) => params[field.key] === base[field.key]);
    };
    input.addEventListener('input', () => {
      params = { ...params, [key]: Number(input.value) };
      sync();
      onChange(params);
    });
    sync();
    const element = h(
      'div',
      { className: 'control' },
      h('div', { className: 'control-head' }, h('span', { textContent: label }), output),
      input,
      h('small', { textContent: `Base: ${show(base[key])}` }),
    );
    return { element, sync };
  });

  reset.addEventListener('click', () => {
    params = base;
    for (const row of rows) row.sync();
    onChange(params);
  });

  return h(
    'section',
    { className: 'card controls' },
    h('h2', { textContent: 'What if…' }),
    ...rows.map((row) => row.element),
    reset,
    h('small', {
      textContent: `Changes recalculate the whole run with the same random numbers, so results stay comparable.`,
    }),
  );
}

export interface PlaybackBar {
  element: HTMLElement;
  update(clock: string): void;
}

export function createPlaybackBar(playback: Playback, onChange: () => void): PlaybackBar {
  const play = h('button', { type: 'button', className: 'primary' });
  const restart = h('button', { type: 'button', textContent: 'Restart' });
  const skip = h('button', { type: 'button', textContent: 'Skip to end' });
  const speed = h(
    'select',
    {},
    ...SPEEDS.map((value) => h('option', { value: `${value}`, textContent: `${value} min per second` })),
  );
  speed.value = `${playback.speed}`;
  const time = h('span', { className: 'clock' });
  const progress = h('progress', { max: 1, attrs: { 'aria-label': 'Run completed' } });

  play.addEventListener('click', () => {
    playback.playing = !playback.playing;
    onChange();
  });
  restart.addEventListener('click', () => {
    playback.restart();
    onChange();
  });
  skip.addEventListener('click', () => {
    playback.skipToEnd();
    onChange();
  });
  speed.addEventListener('change', () => {
    playback.speed = Number(speed.value);
  });

  return {
    element: h(
      'section',
      { className: 'card playback', attrs: { 'aria-label': 'Playback' } },
      h('div', { className: 'buttons' }, play, restart, skip),
      h('label', { className: 'speed' }, 'Speed', speed),
      h('div', { className: 'time' }, time, progress),
    ),
    update(clock) {
      setText(play, playback.playing ? 'Pause' : 'Play');
      play.disabled = playback.finished;
      skip.disabled = playback.finished;
      setText(time, playback.finished ? `${clock} (run finished)` : clock);
      progress.value = playback.progress;
    },
  };
}
