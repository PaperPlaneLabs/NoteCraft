import { mount } from 'svelte';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/caveat/400.css';
import '@fontsource/caveat/600.css';
// Interface type: Recursive (Linear for controls, Casual for headings). Inter stays for page text rendering.
import '@fontsource-variable/recursive/casl.css';
import './app.css';
import App from './App.svelte';

mount(App, { target: document.getElementById('app')! });
document.getElementById('app-intro')?.remove();
