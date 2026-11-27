<script lang="ts">
  import { untrack } from 'svelte';
  import { recolorTargets, type RecolorTarget } from './recolor';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import KeepScreenOnSetting from './KeepScreenOnSetting.svelte';
  import { preferences, inkFor } from './preferences.svelte';
  import { hasNativeInk } from './native-ink';
  import type { Tool } from './model';

  let { tool, label, eraseMode = $bindable(), eraseTarget = $bindable(), recolorTarget = $bindable<RecolorTarget>('all'), filled = $bindable(), initialSection = 'tool', onclose, oncalibrate }:
    { tool: Tool; label: string; recolorTarget?: RecolorTarget; eraseMode: 'stroke' | 'partial'; eraseTarget: 'ink' | 'highlighter' | 'all'; filled: boolean;
      initialSection?: 'tool' | 'stylus' | 'workspace'; onclose: () => void; oncalibrate: () => void } = $props();
  let section = $state(untrack(() => initialSection));
  let contentElement: HTMLDivElement;
  const ink = $derived(inkFor(tool));
  const adjustable = $derived(['pen', 'brush', 'highlighter', 'shape', 'laser', 'eraser', 'recolor'].includes(tool));
  const sections = [{ id: 'tool', label: 'Tool', icon: 'sliders', detail: 'Colour & stroke' }, { id: 'stylus', label: 'Stylus', icon: 'pen', detail: 'Feel & gestures' }, { id: 'workspace', label: 'Workspace', icon: 'grid', detail: 'Theme & layout' }] as const;
</script>

<Modal title="Writing settings" settings onclose={onclose}>
  <div class="writing-settings-layout">
    <nav class="settings-navigation" aria-label="Settings categories">
      {#each sections as item}
        <button class:chosen={section === item.id} aria-label={item.label} aria-pressed={section === item.id} aria-controls="writing-settings-content" onclick={() => { section = item.id; contentElement.scrollTop = 0; }}>
          <Icon name={item.icon} size={20}/><span>{item.label}<small>{item.detail}</small></span>
        </button>
      {/each}
    </nav>
    <div class="writing-settings-content" id="writing-settings-content" bind:this={contentElement}>
      {#key section}
        {#if section === 'tool'}
          <div class="settings-intro"><span class="settings-tool-icon"><Icon name={tool} size={25}/></span><div><h3>{label}</h3><p>{adjustable ? 'Your tool, just the way you like it.' : 'Make room for your next idea.'}</p></div></div>
          {#if adjustable}
            {#if tool !== 'eraser'}
              <div class="ink-sample" aria-label={`Colour and width sample: ${ink.color}, ${ink.size} pixels`}>
                <svg viewBox="0 0 360 84" aria-hidden="true"><path d="M 32 52 C 80 52 88 22 135 28 S 197 64 240 44 S 294 30 328 38" fill="none" stroke={ink.color} stroke-width={ink.size} stroke-opacity={ink.opacity} stroke-linecap="round"/></svg>
                <span>Colour & width</span>
              </div>
              <div class="settings-colour-row"><span>Ink colour</span><label class="settings-colour-input"><span class="colour-input-swatch" style:--swatch={ink.color}><input type="color" aria-label="Tool colour" bind:value={ink.color}/></span><span>{ink.color.toUpperCase()}</span></label></div>
            {/if}
            <label class="range-field">Width <strong>{ink.size} px</strong><input type="range" aria-label="Tool width" min="1" max={tool === 'highlighter' || tool === 'eraser' || tool === 'recolor' ? 60 : 30} step="1" bind:value={ink.size}/></label>
            {#if ['pen', 'brush', 'highlighter', 'shape'].includes(tool)}<label class="range-field">Opacity <strong>{Math.round(ink.opacity * 100)}%</strong><input type="range" aria-label="Ink opacity" min=".1" max="1" step=".05" bind:value={ink.opacity}/></label>{/if}
            {#if ['pen', 'brush'].includes(tool)}
              <div class="settings-section"><h4>Stroke style</h4><label class="field-label">Pen tip<select class="form-input" bind:value={ink.nib}><option value="round">Round</option><option value="calligraphy">Calligraphy</option></select></label>
              <label class="range-field">Smoothing<strong>{Math.round(ink.smoothing * 100)}%</strong><input type="range" aria-label="Ink smoothing" min="0" max="1" step=".05" bind:value={ink.smoothing}/></label><p class="fine-print">Higher smoothing softens uneven curves.</p>
              {#if hasNativeInk() && preferences.nativeInk}<p class="fine-print">Native Pen uses its own smoothing when the round tip is at full opacity.</p>{/if}</div>
            {/if}
            {#if tool === 'shape'}<label class="settings-toggle"><span>Fill shapes<small>Use the ink colour inside each shape.</small></span><input type="checkbox" aria-label="Fill shapes" bind:checked={filled}/></label>{/if}
            {#if tool === 'recolor'}<div class="settings-section"><label class="field-label">Affect<select class="form-input" aria-label="Colour change target" bind:value={recolorTarget}>{#each recolorTargets as target}<option value={target.value}>{target.label}</option>{/each}</select></label><p class="fine-print">Sweep over existing notes to recolour whole strokes, shapes or text items. Width controls the sweep area. Transparency and stroke style stay the same. Undo reverses one sweep.</p></div>{/if}
            {#if tool === 'eraser'}
              <div class="settings-section"><label class="field-label">Erase<select class="form-input" bind:value={eraseMode}><option value="stroke">Whole stroke / object</option><option value="partial">Partial freehand ink</option></select></label><p class="fine-print">{eraseMode === 'stroke' ? 'Remove an entire stroke or object with one touch.' : 'Erase part of a freehand stroke. Shapes and other affected objects are removed whole.'}</p><label class="field-label">Affect<select class="form-input" bind:value={eraseTarget}><option value="ink">Ink & shapes</option><option value="highlighter">Highlighter only</option><option value="all">All objects</option></select></label></div>
            {/if}
            {#if tool === 'laser'}<p class="settings-note"><Icon name="laser" size={18}/>Laser marks fade away and are not saved.</p>{/if}
          {:else}<p class="settings-note">Choose Pen, Brush, Highlight, Eraser, Shapes or Laser in the toolbar to adjust its stroke.</p>{/if}
          {#if tool === 'pen' || tool === 'brush' || tool === 'highlighter'}<button class="secondary-button" aria-label="Glitter" aria-pressed={ink.glitter === true} onclick={() => ink.glitter = !ink.glitter}><Icon name="glitter" size={20}/>Glitter {ink.glitter ? 'on' : 'off'}</button><p class="fine-print">Sparkles stay inside your coloured stroke. Turn on or off here or using the star beside the colour palette.</p>{/if}
          <div class="settings-section"><h4>Quick colours</h4><p class="fine-print">Personalize the palette shared by your writing tools.</p><div class="palette-edit">{#each preferences.palette as colour, i}<label class="colour-input-swatch" style:--swatch={colour}><input type="color" aria-label={'Quick colour ' + (i + 1)} bind:value={preferences.palette[i]}/></label>{/each}</div></div>
        {:else if section === 'stylus'}
          <div class="settings-intro"><div><h3>Make writing feel natural</h3><p>These preferences apply across your notebooks.</p></div></div>
          <label class="settings-toggle"><span>Stylus writes; fingers pan<small>Move around the page without leaving finger marks.</small></span><input type="checkbox" aria-label="Stylus writes; fingers pan" bind:checked={preferences.stylusOnly}/></label>
          {#if hasNativeInk()}
            <label class="settings-toggle"><span>Native ink (experimental)<small>Android writing for the round Pen at full opacity.</small></span><input type="checkbox" aria-label="Native ink (experimental)" bind:checked={preferences.nativeInk}/></label>
            <p class="fine-print">Finished strokes stay editable. Other tips, translucent ink, and dimmed paper use standard ink.</p>
          {/if}
          <div class="settings-section"><h4>Pressure & steadiness</h4>
            <label class="settings-toggle"><span>Use pressure for stroke width<small>Press harder for wider strokes.</small></span><input type="checkbox" aria-label="Use pressure for stroke width" bind:checked={preferences.stylus.pressureEnabled}/></label>
            <label class="range-field">Pressure response<strong>{preferences.stylus.pressureResponse.toFixed(1)}×</strong><input type="range" aria-label="Stylus pressure response" min=".5" max="2" step=".1" disabled={!preferences.stylus.pressureEnabled} bind:value={preferences.stylus.pressureResponse}/></label>
            <p class="fine-print">Higher makes light pressure produce wider ink. Turn pressure off for an even width.</p>
            <label class="range-field">Stabilization<strong>{Math.round(preferences.stylus.stabilization * 100)}%</strong><input type="range" aria-label="Stylus stabilization" min="0" max="1" step=".05" bind:value={preferences.stylus.stabilization}/></label><p class="fine-print">Lower follows the pen closely. Higher steadies small hand movements.</p>
          </div>
          <div class="settings-section"><h4>Shortcuts & alignment</h4><label class="field-label">Stylus shortcut<select class="form-input" value={preferences.stylus.shortcut} onchange={event => preferences.stylus.shortcut = event.currentTarget.value === 'none' ? 'none' : 'eraser'}><option value="eraser">Switch between pen and eraser</option><option value="none">Off</option></select></label><p class="fine-print">Uses the stylus button or double-tap when your tablet supports it.</p><button class="secondary-button full-width" onclick={oncalibrate}><Icon name="pen" size={18}/>Test & adjust stylus</button></div>
          <details class="settings-advanced"><summary>Advanced contact settings</summary><label class="range-field">Minimum contact pressure<strong>{Math.round(preferences.stylus.minimumPressure * 100)}%</strong><input type="range" aria-label="Minimum stylus pressure" min="0" max=".1" step=".01" bind:value={preferences.stylus.minimumPressure}/></label><p class="fine-print">Raise only if the pen leaves unwanted marks. A higher value may miss very light strokes.</p></details>
        {:else}
          <div class="settings-intro"><div><h3>A comfortable workspace</h3><p>Set up the space around your page.</p></div></div>
          <KeepScreenOnSetting/>
          <div class="settings-section"><h4>Appearance</h4><div class="segmented-control" role="group" aria-label="Colour theme">{#each ['light', 'dark', 'system'] as value}<button class:chosen={preferences.theme === value} aria-pressed={preferences.theme === value} onclick={() => preferences.theme = value as typeof preferences.theme}><Icon name={value === 'light' ? 'sun' : value === 'dark' ? 'moon' : 'settings'} size={18}/>{value}</button>{/each}</div><label class="settings-toggle"><span>Dim paper in dark mode<small>Soften page brightness while keeping saved colours.</small></span><input type="checkbox" aria-label="Dim paper in dark mode" bind:checked={preferences.dimPaper}/></label></div>
          <div class="settings-section"><h4>Toolbar position</h4><div class="toolbar-position-choices" role="group" aria-label="Toolbar position">{#each ['top', 'bottom'] as value}<button class:chosen={preferences.toolbarPosition === value} aria-pressed={preferences.toolbarPosition === value} onclick={() => preferences.toolbarPosition = value as typeof preferences.toolbarPosition}><span class="toolbar-position-preview" class:at-bottom={value === 'bottom'}><i></i><span></span><span></span></span><span>{value === 'top' ? 'Top' : 'Bottom'}</span>{#if preferences.toolbarPosition === value}<Icon name="check" size={17}/>{/if}</button>{/each}</div><p class="fine-print">Keep tools above the page or within reach at the bottom.</p></div>
        {/if}
      {/key}
    </div>
  </div>
  <footer class="writing-settings-footer"><span>Changes apply as you go</span><button class="primary-button" onclick={onclose}>Done</button></footer>
</Modal>
