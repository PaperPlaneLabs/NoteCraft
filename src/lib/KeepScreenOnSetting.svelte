<script lang="ts">
  import { preferences } from './preferences.svelte';
  import { supportsKeepScreenOn } from './screen-awake';
</script>

{#if supportsKeepScreenOn()}
  <label class="settings-toggle">
    <span>Keep screen on<small>Prevent the screen from timing out while Notetaker is active.</small></span>
    <input type="checkbox" aria-label="Keep screen on" bind:checked={preferences.keepScreenOn}/>
  </label>
{/if}
