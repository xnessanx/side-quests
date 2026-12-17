import { defineConfig } from 'vite';

// Egen PostCSS-config så att rotprojektets Tailwind-setup inte ärvs.
export default defineConfig({
  css: { postcss: { plugins: [] } },
});
