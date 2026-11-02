// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { loadPreferences, preferences } from './preferences.svelte';
import { defaultStylus } from './stylus';

afterEach(() => { localStorage.clear(); preferences.stylus = defaultStylus(); });

it.each([
  [{ offsetX: -1.5, offsetY: 2 }, -1.5, 2],
  [{ offsetX: -20, offsetY: 20 }, -20, 20],
  [{}, 0, 0],
  [{ offsetX: '2', offsetY: null }, 0, 0],
  [{ offsetX: -21, offsetY: 21 }, 0, 0],
])('validates saved alignment independently of other stylus settings: %j', (stylus, x, y) => {
  preferences.stylus.offsetX = 5; preferences.stylus.offsetY = 5;
  localStorage.setItem('notetaker-preferences', JSON.stringify({ stylus: { ...stylus, stabilization: .4 } }));
  loadPreferences();
  expect(preferences.stylus).toMatchObject({ offsetX: x, offsetY: y, stabilization: .4 });
});
