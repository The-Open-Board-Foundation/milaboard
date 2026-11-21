import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';
import { DEFAULT_BACKEND_PORT, DEFAULT_FRONTEND_PORT, parsePort } from './src/shared/config/ports';

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const backendPort = parsePort(env.PORT, DEFAULT_BACKEND_PORT, 'PORT');
  const frontendPort = parsePort(env.MILABOARD_FRONTEND_PORT, DEFAULT_FRONTEND_PORT, 'MILABOARD_FRONTEND_PORT');
  const configuredHost = env.MILABOARD_HOST || '127.0.0.1';
  const proxyHost = ['localhost', '127.0.0.1', '::1'].includes(configuredHost) ? configuredHost : '127.0.0.1';
  const proxyAddress = proxyHost === '::1' ? '[::1]' : proxyHost;

  return {
    plugins: [tailwindcss(), react()],
    server: {
      host: '127.0.0.1',
      port: frontendPort,
      strictPort: true,
      proxy: {
        '/api': { target: `http://${proxyAddress}:${backendPort}`, ws: true },
        '/media': { target: `http://${proxyAddress}:${backendPort}` }
      },
      fs: {
        deny: ['.env', '.env.*', '*.sqlite*', '*.sqlite3*', '*.db*', '*.pem', '*.crt', '*.key', '**/.git/**', '**/src/backend/**', '**/*.map']
      }
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true
    }
  };
});
