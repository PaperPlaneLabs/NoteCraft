import type { Stroke } from './model';
import type { InkSettings } from './preferences.svelte';
import type { StylusSettings } from './stylus';
import { normalizeInkOutlines } from './ink-geometry';
import { snapHeldStroke } from './shape-snap';

type Bridge = { configure: (json: string) => void; acknowledge: (token: string) => void; finish: () => void };
declare global { interface Window { NotetakerInk?: Bridge } }
type Settings = { enabled: boolean; pageId: string; width: number; height: number; tool: string; ink: InkSettings; stylus: StylusSettings };
type Surface = { canvas: HTMLCanvasElement; settings: () => Settings; commit: (stroke: Stroke) => Promise<void>; activity: (active: boolean) => void; pending: Promise<void> };
type Finished = { surfaceId: string; pageId: string; token: string; stroke: Stroke; outlines: [number, number][][]; held?: boolean };
const surfaces = new Map<string, Surface>();
let observer: MutationObserver | undefined, frame = 0, previous = '';
export const hasNativeInk = () => typeof window !== 'undefined' && !!window.NotetakerInk;

function rectangle(rect: DOMRect) { return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }; }
function configure() {
  frame = 0;
  const bridge = window.NotetakerInk; if (!bridge) return;
  const blocked = !!document.querySelector('dialog[open]');
  const values = [...surfaces].flatMap(([id, entry]) => {
    const settings = entry.settings(), canvas = entry.canvas, rect = canvas.getBoundingClientRect();
    if (!settings.enabled || settings.tool !== 'pen' || settings.ink.nib !== 'round' || settings.ink.glitter || settings.ink.opacity !== 1 || blocked || document.hidden || !canvas.isConnected || !rect.width || !rect.height) return [];
    const clip = { left: Math.max(0, rect.left), top: Math.max(0, rect.top), right: Math.min(innerWidth, rect.right), bottom: Math.min(innerHeight, rect.bottom) };
    // Clip to every scrolling/hidden ancestor, including the editor viewport.
    for (let parent = canvas.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent), box = parent.getBoundingClientRect();
      if (style.filter && style.filter !== 'none') return [];
      if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { clip.left = Math.max(clip.left, box.left); clip.right = Math.min(clip.right, box.right); }
      if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { clip.top = Math.max(clip.top, box.top); clip.bottom = Math.min(clip.bottom, box.bottom); }
    }
    if (clip.right <= clip.left || clip.bottom <= clip.top) return [];
    return [{ id, ...settings, rect: rectangle(rect), clip }];
  });
  const excluded = [...document.querySelectorAll('button,input,select,textarea,.toolbar-dock,.page-sidebar,.editor-footer,.dropdown-menu,.zoom-menu,.notebook-search')]
    .filter(e => e.getClientRects().length).map(e => rectangle(e.getBoundingClientRect()));
  const value = JSON.stringify({ surfaces: values, excluded, density: devicePixelRatio || 1 });
  if (value !== previous) { previous = value; bridge.configure(value); }
}
export function refreshNativeInk() { if (hasNativeInk() && !frame) frame = requestAnimationFrame(configure); }
async function finished(event: Event) {
  const detail = (event as CustomEvent<Finished>).detail;
  if (!detail || typeof detail.token !== 'string') return;
  const entry = surfaces.get(detail.surfaceId);
  try {
    if (!entry || entry.settings().pageId !== detail.pageId) throw new Error('Native ink page is no longer mounted');
    let stroke = detail.stroke;
    if (detail.held) stroke = snapHeldStroke(stroke);
    if (stroke === detail.stroke) {
      try {
        const geometry = normalizeInkOutlines(detail.outlines);
        if (!geometry.length) throw new Error('Native ink produced an empty outline');
        stroke = { ...stroke, inkGeometry: geometry };
      } catch (error) { console.error('Native outline fallback:', error); }
    }
    entry.pending = entry.pending.catch(() => {}).then(() => entry.commit(stroke));
    await entry.pending;
  } catch (error) {
    console.error('Native ink handoff:', error);
  } finally { window.NotetakerInk?.acknowledge(detail.token); entry?.activity(false); }
}
function started(event: Event) {
  const id = (event as CustomEvent<{ surfaceId: string }>).detail?.surfaceId;
  const entry = surfaces.get(id); if (entry) entry.activity(event.type === 'notetaker-native-ink-started');
}
export function attachNativeInk(canvas: HTMLCanvasElement, settings: Surface['settings'], commit: Surface['commit'], activity: Surface['activity']) {
  if (!hasNativeInk()) return () => {};
  const id = crypto.randomUUID();
  surfaces.set(id, { canvas, settings, commit, activity, pending: Promise.resolve() });
  if (!observer) {
    observer = new MutationObserver(refreshNativeInk);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    window.addEventListener('notetaker-native-ink-finished', finished);
    window.addEventListener('notetaker-native-ink-started', started);
    window.addEventListener('notetaker-native-ink-cancelled', started);
    window.addEventListener('resize', refreshNativeInk);
    window.addEventListener('scroll', refreshNativeInk, true);
    document.addEventListener('visibilitychange', refreshNativeInk);
  }
  const resize = new ResizeObserver(refreshNativeInk); resize.observe(canvas);
  refreshNativeInk();
  return () => {
    resize.disconnect(); surfaces.delete(id); previous = ''; configure();
    if (!surfaces.size) {
      observer?.disconnect(); observer = undefined;
      window.removeEventListener('notetaker-native-ink-finished', finished);
      window.removeEventListener('notetaker-native-ink-started', started);
      window.removeEventListener('notetaker-native-ink-cancelled', started);
      window.removeEventListener('resize', refreshNativeInk);
      window.removeEventListener('scroll', refreshNativeInk, true);
      document.removeEventListener('visibilitychange', refreshNativeInk);
      cancelAnimationFrame(frame); frame = 0;
    }
  };
}
export async function flushNativeInk() {
  if (!hasNativeInk()) return;
  await new Promise<void>((resolve, reject) => {
    const complete = () => { clearTimeout(timer); window.removeEventListener('notetaker-native-ink-idle', complete); resolve(); };
    const timer = setTimeout(() => { window.removeEventListener('notetaker-native-ink-idle', complete); reject(new Error('Native ink is still finishing. Please try again.')); }, 5000);
    window.addEventListener('notetaker-native-ink-idle', complete);
    window.NotetakerInk!.finish();
  });
}
