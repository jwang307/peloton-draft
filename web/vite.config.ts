import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Supports GitHub Pages subpath deployment via VITE_BASE_PATH (e.g. "/peloton-draft/")
  base: process.env.VITE_BASE_PATH ?? './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
