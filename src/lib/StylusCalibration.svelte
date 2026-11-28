<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import NotebookCanvas from './NotebookCanvas.svelte';
  import { createPage, immutablePage, type Page } from './model';
  import { preferences, savePreferences } from './preferences.svelte';
  import { STYLUS_OFFSET_LIMIT } from './stylus';

  let { onclose }: { onclose: () => void } = $props();
  let offsetX = $state(untrack(() => preferences.stylus.offsetX));
  let offsetY = $state(untrack(() => preferences.stylus.offsetY));
  let adjusted = $state(true);
  let padWidth = $state(580);
  let canvasView: NotebookCanvas;
  // This scratch page never enters the notebook library or its undo history.
  let page = $state.raw<Page>(immutablePage({ ...createPage('dotted', '#fffefb'), format: 'a5', landscape: true }));
  const zoom = $derived(Math.max(.1, padWidth / 820));
  const stylus = $derived({ ...preferences.stylus, offsetX: adjusted ? offsetX : 0, offsetY: adjusted ? offsetY : 0 });
  const ink = $derived({ ...preferences.inks.pen, color: adjusted ? '#2586ed' : '#697586' });
  const changed = $derived(offsetX !== preferences.stylus.offsetX || offsetY !== preferences.stylus.offsetY);
  const noop = () => {};

  function shift(axis: 'x' | 'y', value: number) {
    canvasView?.finishInteraction();
    const next = Number.isFinite(value) ? Math.max(-STYLUS_OFFSET_LIMIT, Math.min(STYLUS_OFFSET_LIMIT, Math.round(value * 2) / 2)) : 0;
    if (axis === 'x') offsetX = next; else offsetY = next;
    adjusted = true;
  }
  function compare(value: boolean) { canvasView?.finishInteraction(); adjusted = value; }
  function reset() { shift('x', 0); shift('y', 0); }
  function direction(value: number, positive: string, negative: string) {
    return value === 0 ? 'No shift' : `${Math.abs(value)} px ${value > 0 ? positive : negative}`;
  }
  function save() {
    preferences.stylus.offsetX = offsetX; preferences.stylus.offsetY = offsetY;
    savePreferences(); onclose();
  }
</script>

<Modal title="Stylus alignment" calibration onclose={onclose}>
  <p class="calibration-intro">Find the spot that feels right. Adjust the ink, scribble, and compare before saving.</p>
  <div class="calibration-layout">
    <div class="calibration-controls">
      <div class="calibration-control-heading"><Icon name="pen" size={19}/><h3>Move the ink</h3></div>
      <p class="calibration-help">Ink a little below your tip? Start with <strong>1–2 px up</strong>.</p>
      <div class="offset-axis">
        <label for="stylus-offset-x">Horizontal <span>{direction(offsetX, 'right', 'left')}</span></label>
        <div class="offset-stepper">
          <button aria-label="Move ink left 1 pixel" disabled={offsetX <= -STYLUS_OFFSET_LIMIT} onclick={() => shift('x', offsetX - 1)}>←</button>
          <input id="stylus-offset-x" aria-label="Horizontal offset (pixels)" type="number" min={-STYLUS_OFFSET_LIMIT} max={STYLUS_OFFSET_LIMIT} step="0.5" value={offsetX} onchange={e => shift('x', e.currentTarget.valueAsNumber)}/>
          <button aria-label="Move ink right 1 pixel" disabled={offsetX >= STYLUS_OFFSET_LIMIT} onclick={() => shift('x', offsetX + 1)}>→</button>
        </div>
      </div>
      <div class="offset-axis">
        <label for="stylus-offset-y">Vertical <span>{direction(offsetY, 'down', 'up')}</span></label>
        <div class="offset-stepper">
          <button aria-label="Move ink up 1 pixel" disabled={offsetY <= -STYLUS_OFFSET_LIMIT} onclick={() => shift('y', offsetY - 1)}>↑</button>
          <input id="stylus-offset-y" aria-label="Vertical offset (pixels)" type="number" min={-STYLUS_OFFSET_LIMIT} max={STYLUS_OFFSET_LIMIT} step="0.5" value={offsetY} onchange={e => shift('y', e.currentTarget.valueAsNumber)}/>
          <button aria-label="Move ink down 1 pixel" disabled={offsetY >= STYLUS_OFFSET_LIMIT} onclick={() => shift('y', offsetY + 1)}>↓</button>
        </div>
      </div>
      <button class="text-button reset-offset" onclick={reset}>Reset to zero</button>
      <p class="calibration-help">Arrows move 1 px. Type a value for 0.5 px steps. Negative X moves left; negative Y moves up.</p>
      <div class="calibration-status"><span class="status-dot"></span><p>{changed ? 'Preview only. Save when it feels right.' : 'Testing your saved alignment.'}</p></div>
    </div>
    <div class="calibration-test">
      <div class="calibration-pad-heading"><h3>Try it here</h3><div class="calibration-comparison" aria-label="Test pad correction">
        <button class:chosen={!adjusted} aria-pressed={!adjusted} onclick={() => compare(false)}><span class="ink-sample original"></span>No offset</button>
        <button class:chosen={adjusted} aria-pressed={adjusted} onclick={() => compare(true)}><span class="ink-sample"></span>Adjusted</button>
      </div></div>
      <div class="calibration-pad" bind:clientWidth={padWidth}>
        <NotebookCanvas bind:this={canvasView} {page} {ink} {stylus} {zoom} tool="pen" shape="line" filled={false} stylusOnly={true} readOnly={false}
          eraseMode="stroke" eraseTarget="ink" onchange={next => page = immutablePage(next)} oninsert={noop} onedit={noop} onpan={noop} onzoom={noop} onselect={noop}/>
        <svg class="calibration-targets" viewBox="0 0 820 580" fill="none" aria-hidden="true">
          {#each [145, 290, 435] as y}{#each [164, 410, 656] as x}
            <path d={`M${x - 13},${y}h26 M${x},${y - 13}v26`}/><circle cx={x} cy={y} r="5"/>
          {/each}{/each}
        </svg>
      </div>
      <div class="calibration-pad-footer"><span>Scratch pad · never saved to your notes</span><div>
        <button class="text-button" disabled={!page.strokes.length} onclick={() => page = immutablePage({ ...page, strokes: page.strokes.slice(0, -1) })}>Undo</button>
        <button class="text-button" disabled={!page.strokes.length} onclick={() => page = immutablePage({ ...page, strokes: [] })}>Clear pad</button>
      </div></div>
      <p class="calibration-help">Tap the targets and draw slow lines with your usual grip. New strokes use the selected mode; earlier scribbles stay put. Uses your current pen settings.</p>
    </div>
  </div>
  <div class="calibration-footer"><p>Saved on this device for new stylus input in every notebook. Mouse and touch keep their normal position. Reset to zero and save to turn it off.</p><div>
    <button class="secondary-button" onclick={onclose}>Cancel</button><button class="primary-button" onclick={save}>Save offset</button>
  </div></div>
</Modal>

<style>
  .calibration-intro{font-size:14px;color:var(--secondary);line-height:1.7;margin-bottom:22px}
  .calibration-layout{display:grid;grid-template-columns:222px minmax(0,1fr);gap:28px}
  h3{font-size:15px;font-weight:600;margin:0;color:var(--ink)}
  .calibration-control-heading{display:flex;align-items:center;gap:9px;color:var(--accent);margin-bottom:12px}
  .calibration-help{font-size:12px;line-height:1.8;color:var(--secondary)}
  .calibration-help strong{color:var(--ink);font-weight:500}
  .offset-axis{margin-top:22px}
  .offset-axis label{display:flex;justify-content:space-between;gap:8px;font-size:13px;font-weight:500;margin-bottom:9px;color:var(--ink)}
  .offset-axis label span{font-size:12px;font-weight:400;color:var(--secondary)}
  .offset-stepper{display:flex;align-items:center;border:1px solid var(--border);border-radius:10px;overflow:hidden;background:var(--panel)}
  .offset-stepper button{width:48px;min-height:46px;flex-shrink:0;font-size:23px;color:var(--accent)}
  .offset-stepper button:hover:not(:disabled){background:var(--hover)}
  .offset-stepper input{width:100%;min-width:0;min-height:46px;background:transparent;border:0;border-inline:1px solid var(--border);text-align:center;font-size:16px;color:var(--ink);padding:0 4px}
  .reset-offset{padding-left:0;margin-top:9px;margin-bottom:8px}
  .calibration-status{display:flex;align-items:baseline;gap:8px;border-top:1px solid var(--border);margin-top:18px;padding-top:14px;font-size:12px;line-height:1.7;color:var(--secondary)}
  .calibration-pad-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px;min-height:38px}
  .calibration-comparison{display:flex;gap:3px;padding:3px;border:1px solid var(--border);border-radius:10px;background:var(--workspace)}
  .calibration-comparison button{display:flex;align-items:center;gap:6px;min-height:36px;padding:0 10px;border-radius:7px;font-size:12px;color:var(--secondary)}
  .calibration-comparison button.chosen{background:var(--panel);color:var(--ink);box-shadow:0 1px 4px #0000000c}
  .ink-sample{width:7px;height:7px;border-radius:50%;background:#2586ed}
  .ink-sample.original{background:#697586}
  .calibration-pad{position:relative;width:100%;aspect-ratio:820/580;border:1px solid #d5dce5;border-radius:12px;overflow:hidden;background:#fffefb;isolation:isolate}
  .calibration-pad :global(.ink-canvas){position:absolute;inset:0;display:block;width:100%;height:100%}
  .calibration-targets{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;stroke:#8497ac;stroke-width:1.2;opacity:.65}
  .calibration-pad-footer{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:4px 0 8px;color:var(--secondary);font-size:12px}
  .calibration-pad-footer>div{display:flex}
  .calibration-pad-footer .text-button{font-size:12px;padding-inline:8px;min-height:40px}
  .calibration-footer{display:flex;align-items:center;justify-content:space-between;gap:28px;margin-top:24px;border-top:1px solid var(--border);padding-top:18px}
  .calibration-footer>p{font-size:12px;line-height:1.8;color:var(--secondary);max-width:480px}
  .calibration-footer>div{display:flex;gap:10px}
  @media(max-width:720px){
    .calibration-layout{grid-template-columns:1fr;gap:20px}
    .calibration-controls{display:grid;grid-template-columns:1fr 1fr;gap:12px 16px}
    .calibration-control-heading,.calibration-controls>.calibration-help,.calibration-status{grid-column:1/-1;margin:0}
    .offset-axis{margin:0}.reset-offset{grid-column:1/-1;margin:0;padding:0;min-height:32px}
    .calibration-footer{flex-direction:column;align-items:stretch;gap:12px;margin-top:18px}
    .calibration-footer>div{justify-content:flex-end}
    .calibration-pad-footer{flex-wrap:wrap}
  }
</style>
