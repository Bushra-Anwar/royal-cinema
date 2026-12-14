import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  root: path.resolve(__dirname, 'Frontend'),
  build: {
    outDir: path.resolve(__dirname, 'dist-modern'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        modern: path.resolve(__dirname, 'Frontend/modern.html')
      }
    }
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3000'
    }
  }
});
