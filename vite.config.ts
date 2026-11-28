import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { configProfilePlugin } from './config/profilePlugin.ts';

export default defineConfig({
  // vitest 3 bundles its own copy of vite's types, so the plugin type does not line up exactly.
  plugins: [react() as never, configProfilePlugin() as never],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173 },
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
