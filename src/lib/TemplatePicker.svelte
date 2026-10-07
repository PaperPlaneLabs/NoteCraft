<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from './Modal.svelte';
  import Icon from './Icon.svelte';
  import TemplatePreview from './TemplatePreview.svelte';
  import { PAPER_LABELS, type Page, type Paper, type PageFormat } from './model';
  import { PAGE_FORMATS, PAPER_COLORS, TEMPLATE_GROUPS, pageDimensions, templateOf, automaticLineColor, type PageTemplate } from './templates';
  import { templateBackground } from './files';
  let { page, pageCount, onclose, onapply }:
    { page: Page; pageCount: number; onclose: () => void; onapply: (template: PageTemplate, all: boolean, fitContent: boolean, keepBackground: boolean) => void } = $props();
  const initial = untrack(() => templateOf(page));
  let draft = $state<PageTemplate>({ ...initial, format: initial.format ?? 'a4', density: initial.density ?? 5, lineWidth: initial.lineWidth ?? 5 });
  let tab = $state<'builtin' | 'custom'>(initial.background ? 'custom' : 'builtin');
  let customBackground = $state(initial.background ?? ''), backgroundName = $state(initial.background ? 'Current page background' : '');
  let scope = $state('current'), fitContent = $state(true), keepBackground = $state(!!initial.background);
  let busy = $state(false), error = $state(''), importInput: HTMLInputElement;
  let closedGroups = $state<string[]>([]);
  const preview = $derived({ ...draft, background: tab === 'custom' ? customBackground || undefined : undefined,
    backgroundFit: tab === 'custom' ? draft.backgroundFit ?? 'contain' : undefined });
  const dimensions = $derived(pageDimensions(draft));
  const previous = $derived(pageDimensions(page));
  const resizing = $derived(dimensions.width !== previous.width || dimensions.height !== previous.height);
  function choosePaper(paper: Paper) { draft.paper = paper; }
  function toggleGroup(label: string) { closedGroups = closedGroups.includes(label) ? closedGroups.filter(g => g !== label) : [...closedGroups, label]; }
  async function importBackground(file: File) {
    busy = true; error = '';
    try {
      const source = await templateBackground(file);
      customBackground = source; backgroundName = file.name; draft.paper = 'blank'; draft.backgroundFit = 'contain';
    } catch (e) { error = e instanceof Error ? e.message : String(e); }
    finally { busy = false; }
  }
  function apply() { onapply({ ...preview }, scope === 'all', fitContent, tab === 'builtin' && keepBackground); }
</script>
<Modal title="Page template" {onclose} wide>
  <div class="template-tabs-row">
    <div class="segmented-control template-tabs" role="tablist" aria-label="Template source">
      <button role="tab" aria-selected={tab === 'builtin'} class:chosen={tab === 'builtin'} onclick={() => tab = 'builtin'}><Icon name="grid" size={17}/>Built-in</button>
      <button role="tab" aria-selected={tab === 'custom'} class:chosen={tab === 'custom'} onclick={() => tab = 'custom'}><Icon name="image" size={17}/>Custom</button>
    </div>
    <div class="template-size-controls">
      <label>Size<select aria-label="Page size" value={draft.format} onchange={e => draft.format = e.currentTarget.value as PageFormat}>{#each Object.entries(PAGE_FORMATS) as [value, format]}<option value={value}>{format.label}</option>{/each}</select></label>
      <label>Orientation<select aria-label="Page orientation" value={draft.landscape ? 'landscape' : 'portrait'} onchange={e => draft.landscape = e.currentTarget.value === 'landscape'}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
    </div>
  </div>
  <div class="template-scroll-body">
    <div class="template-customization">
      <div class="template-live-preview"><TemplatePreview template={preview}/><span>{PAGE_FORMATS[draft.format as PageFormat].label} · {dimensions.width} × {dimensions.height}</span></div>
      <div class="template-controls">
        <div class="template-control-label">Paper colour</div>
        <div class="template-colors">{#each PAPER_COLORS as swatch}<button class:chosen={draft.color === swatch.color} style:--paper-color={swatch.color} aria-label={swatch.label + ' paper'} aria-pressed={draft.color === swatch.color} title={swatch.label} onclick={() => draft.color = swatch.color}>{#if draft.color === swatch.color}<Icon name="check" size={20}/>{/if}</button>{/each}
          <label class="template-custom-color" title="Custom paper colour"><Icon name="plus" size={22}/><input type="color" aria-label="Custom paper colour" bind:value={draft.color}/></label>
        </div>
        <label class="template-range"><span>Density</span><input type="range" aria-label="Template density" min="1" max="10" step="1" bind:value={draft.density}/><output>{draft.density}</output></label>
        <label class="template-range"><span>Line width</span><input type="range" aria-label="Template line width" min="1" max="10" step="1" bind:value={draft.lineWidth}/><output>{draft.lineWidth}</output></label>
        <div class="template-line-color"><span>Line colour</span><label class="line-color-input" style:--line-color={draft.lineColor ?? automaticLineColor(draft.color)}><input type="color" aria-label="Template line colour" value={draft.lineColor ?? automaticLineColor(draft.color)} oninput={e => draft.lineColor = e.currentTarget.value}/></label><button class="text-button" class:chosen={!draft.lineColor} onclick={() => draft.lineColor = undefined}>Auto contrast</button></div>
      </div>
    </div>
    {#if tab === 'builtin'}
      {#each TEMPLATE_GROUPS as group}
        <section class="template-group">
          <button class="template-group-heading" aria-expanded={!closedGroups.includes(group.label)} onclick={() => toggleGroup(group.label)}><span>{group.label}{#if group.papers.includes(draft.paper)}<i></i>{/if}</span><Icon name={closedGroups.includes(group.label) ? 'down' : 'up'} size={18}/></button>
          {#if !closedGroups.includes(group.label)}<div class="template-grid">{#each group.papers as paper}<button class="template-card" class:chosen={draft.paper === paper} aria-label={'Template ' + PAPER_LABELS[paper]} aria-pressed={draft.paper === paper} onclick={() => choosePaper(paper)}><div class="template-card-paper"><TemplatePreview template={{ ...preview, paper }}/>{#if draft.paper === paper}<span class="template-selected-mark"><Icon name="check" size={14}/></span>{/if}</div><span>{PAPER_LABELS[paper]}</span></button>{/each}</div>{/if}
        </section>
      {/each}
      {#if page.background}<label class="checkbox-label template-background-check"><input type="checkbox" bind:checked={keepBackground}/>Keep existing image/PDF backgrounds</label>{/if}
    {:else}
      <section class="custom-template-section"><Icon name="image" size={32}/><h3>{backgroundName || 'Make your own paper'}</h3><p>Use an image or the first page of a PDF as a writing background. It will be saved with your notebook.</p><button class="secondary-button" disabled={busy} onclick={() => importInput.click()}><Icon name="plus" size={18}/>{busy ? 'Opening template…' : customBackground ? 'Replace custom template' : 'Import image or PDF'}</button>
        {#if customBackground}<label class="custom-background-fit">Image fit<select class="form-input" aria-label="Custom template fit" value={draft.backgroundFit ?? 'contain'} onchange={e => draft.backgroundFit = e.currentTarget.value as 'contain' | 'cover'}><option value="contain">Fit whole image</option><option value="cover">Fill page (crop edges)</option></select></label><p>Adjust the page size and orientation above to match your template.</p>{/if}
        {#if error}<p class="template-error" role="alert">{error}</p>{/if}
      </section>
    {/if}
  </div>
  <div class="template-footer">
    <div class="template-apply-note">{#if resizing}<label class="checkbox-label"><input type="checkbox" bind:checked={fitContent}/>Fit existing content to new size</label>{:else}<p>Page colours and patterns save and export.<br/>New pages inherit the current page’s template.</p>{/if}</div>
    <div class="template-apply"><select aria-label="Apply template to" value={scope} onchange={e => scope = e.currentTarget.value}><option value="current">Current page</option><option value="all">All {pageCount} pages</option></select><button class="primary-button" disabled={busy || (tab === 'custom' && !customBackground)} onclick={apply}>Apply template<Icon name="check" size={18}/></button></div>
  </div>
  <input bind:this={importInput} type="file" class="hidden-input" accept="image/png,image/jpeg,image/webp,application/pdf,.pdf" aria-label="Import custom template" onchange={e => { const file = e.currentTarget.files?.[0]; if (file) void importBackground(file); e.currentTarget.value = ''; }}/>
</Modal>
