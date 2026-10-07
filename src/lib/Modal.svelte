<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  let { title, onclose, children, wide = false }: { title: string; onclose: () => void; children: Snippet; wide?: boolean } = $props();
  let element: HTMLDialogElement;
  onMount(() => element.showModal());
</script>
<dialog bind:this={element} class="modal" class:template-modal={wide} onclose={onclose} oncancel={onclose} aria-label={title}>
  <div class="modal-heading"><h2>{title}</h2><button class="icon-button" aria-label="Close dialog" onclick={onclose}><Icon name="close"/></button></div>
  {@render children()}
</dialog>
