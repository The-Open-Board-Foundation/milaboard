import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { DEFAULT_BACKEND_PORT, DEFAULT_FRONTEND_PORT, parsePort } from './src/shared/config/ports';

function precompressAssets(): Plugin {
  return {
    name: 'precompress-assets',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(output, bundle) {
        if (!output.dir) return;
        for (const [fileName, entry] of Object.entries(bundle)) {
          if (!/^assets\/.*\.(?:js|mjs|css)$/.test(fileName)) continue;
          const source = Buffer.from(entry.type === 'chunk' ? entry.code : entry.source);
          const brotli = brotliCompressSync(source, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 5 }
          });
          const gzip = gzipSync(source);
          if (brotli.length < source.length) this.emitFile({ type: 'asset', fileName: fileName + '.br', source: brotli });
          if (gzip.length < source.length) this.emitFile({ type: 'asset', fileName: fileName + '.gz', source: gzip });
        }
      }
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const backendPort = parsePort(env.PORT, DEFAULT_BACKEND_PORT, 'PORT');
  const frontendPort = parsePort(env.MILABOARD_FRONTEND_PORT, DEFAULT_FRONTEND_PORT, 'MILABOARD_FRONTEND_PORT');
  const configuredHost = env.MILABOARD_HOST || '127.0.0.1';
  const proxyHost = ['localhost', '127.0.0.1', '::1'].includes(configuredHost) ? configuredHost : '127.0.0.1';
  const proxyAddress = proxyHost === '::1' ? '[::1]' : proxyHost;

  return {
    plugins: [tailwindcss(), react(), precompressAssets()],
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
      emptyOutDir: true,
      rollupOptions: {
        output: {
          onlyExplicitManualChunks: true,
          manualChunks(id) {
            if (id === '\0commonjsHelpers.js' || /\/node_modules\/(?:react|react-dom|scheduler)\//.test(id)) return 'react-runtime';
            if (id.endsWith('/node_modules/pdfjs-dist/legacy/build/pdf.mjs')) return 'pdf-viewer-runtime';
          }
        }
      }
    }
  };
});
