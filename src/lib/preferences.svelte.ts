import type { Tool } from './model';
import { defaultStylus, STYLUS_OFFSET_LIMIT } from './stylus';
export type InkSettings = { color: string; size: number; opacity: number; smoothing: number; glitter?: boolean; nib: 'round' | 'calligraphy' | 'glitter' };
const ink = (color: string, size: number, opacity = 1): InkSettings => ({ color, size, opacity, smoothing: .65, nib: 'round' });
export const preferences = $state({
  theme: 'system' as 'system' | 'light' | 'dark', systemDark: false, dimPaper: false, stylusOnly: true,
  keepScreenOn: false,
  toolbarPosition: 'top' as 'top' | 'bottom',
  stylus: defaultStylus(),
  nativeInk: false,
  inks: { recolor: ink('#9959f5', 24), pen: ink('#293444', 4), brush: ink('#2586ed', 10), highlighter: ink('#ffca45', 24, .3), eraser: ink('#293444', 18), shape: ink('#2586ed', 3), laser: ink('#fa535d', 5), text: ink('#293444', 4) } as Record<string, InkSettings>,
  palette: ['#293444', '#fa535d', '#00bfda', '#ff9148', '#9959f5', '#ffffff'],
});
export const isDark = () => preferences.theme === 'dark' || (preferences.theme === 'system' && preferences.systemDark);
export const inkFor = (tool: Tool) => preferences.inks[tool] || preferences.inks.pen;
export function loadPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem('notetaker-preferences') || '{}');
    if (['system', 'light', 'dark'].includes(saved.theme)) preferences.theme = saved.theme;
    if (typeof saved.dimPaper === 'boolean') preferences.dimPaper = saved.dimPaper;
    if (typeof saved.stylusOnly === 'boolean') preferences.stylusOnly = saved.stylusOnly;
    if (typeof saved.keepScreenOn === 'boolean') preferences.keepScreenOn = saved.keepScreenOn;
    if (typeof saved.nativeInk === 'boolean') preferences.nativeInk = saved.nativeInk;
    const pen = saved.stylus;
    if (pen && typeof pen === 'object') {
      if (Number.isFinite(pen.stabilization) && pen.stabilization >= 0 && pen.stabilization <= 1) preferences.stylus.stabilization = pen.stabilization;
      if (typeof pen.pressureEnabled === 'boolean') preferences.stylus.pressureEnabled = pen.pressureEnabled;
      if (Number.isFinite(pen.pressureResponse) && pen.pressureResponse >= .5 && pen.pressureResponse <= 2) preferences.stylus.pressureResponse = pen.pressureResponse;
      if (Number.isFinite(pen.minimumPressure) && pen.minimumPressure >= 0 && pen.minimumPressure <= .1) preferences.stylus.minimumPressure = pen.minimumPressure;
      if (['eraser', 'none'].includes(pen.shortcut)) preferences.stylus.shortcut = pen.shortcut;
      for (const axis of ['offsetX', 'offsetY'] as const) {
        preferences.stylus[axis] = Number.isFinite(pen[axis]) && Math.abs(pen[axis]) <= STYLUS_OFFSET_LIMIT ? pen[axis] : 0;
      }
    }
    if (['top', 'bottom'].includes(saved.toolbarPosition)) preferences.toolbarPosition = saved.toolbarPosition;
    const hex = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
    if (Array.isArray(saved.palette) && saved.palette.length >= 3 && saved.palette.length <= 12 && saved.palette.every(hex)) preferences.palette = saved.palette;
    for (const key of Object.keys(preferences.inks)) {
      const v = saved.inks?.[key];
      if (v && hex(v.color) && Number.isFinite(v.size) && v.size >= 1 && v.size <= 60 && Number.isFinite(v.opacity) && v.opacity >= .1 && v.opacity <= 1 && Number.isFinite(v.smoothing) && v.smoothing >= 0 && v.smoothing <= 1 && ['round', 'calligraphy', 'glitter'].includes(v.nib)) preferences.inks[key] = { ...v, nib: v.nib === 'glitter' ? 'round' : v.nib, glitter: v.glitter === true || v.nib === 'glitter' };
    }
  } catch { /* A damaged preference file must never prevent opening notebooks. */ }
}
export function savePreferences() {
  try { const { systemDark: _, ...saved } = $state.snapshot(preferences); localStorage.setItem('notetaker-preferences', JSON.stringify(saved)); } catch { /* Notes are saved independently. */ }
}
