<script lang="ts">
  import Icon from './Icon.svelte';
  import { preferences, isDark } from './preferences.svelte';
</script>
<button class="icon-button" aria-label={isDark() ? 'Switch to light mode' : 'Switch to dark mode'} title={isDark() ? 'Light mode' : 'Dark mode'} onclick={() => preferences.theme = isDark() ? 'light' : 'dark'}><Icon name={isDark() ? 'sun' : 'moon'} size={21}/></button>
