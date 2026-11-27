<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  let { title, onclose, children, wide = false, calibration = false, settings = false }: { title: string; onclose: () => void; children: Snippet; wide?: boolean; calibration?: boolean; settings?: boolean } = $props();
  let element: HTMLDialogElement;
  onMount(() => element.showModal());
</script>
<dialog bind:this={element} class="modal" class:template-modal={wide} class:calibration-modal={calibration} class:writing-settings-modal={settings} onclose={onclose} oncancel={onclose} aria-label={title}>
  <div class="modal-heading"><h2>{title}</h2><button class="icon-button" aria-label="Close dialog" onclick={onclose}><Icon name="close"/></button></div>
  {@render children()}
</dialog>
