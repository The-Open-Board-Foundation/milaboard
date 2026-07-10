import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: Number(process.env.PORT) || 5173,
    proxy: {
      '/api': 'http://localhost:4000'
    },
    allowedHosts: ['milaboard.bysalad.studio']
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
