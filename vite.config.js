import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.PORT) || 5173,
    proxy: {
      '/api': { target: 'http://localhost:4000', ws: true }
    },
    fs: {
      deny: ['.env', '.env.*', '*.sqlite*', '*.sqlite3*', '*.db*', '*.pem', '*.crt', '*.key', '**/.git/**', '**/src/backend/**', '**/*.map']
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
