import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import inject from '@rollup/plugin-inject';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { DEFAULT_BACKEND_PORT, DEFAULT_FRONTEND_PORT, parsePort } from './src/shared/config/ports';

const require = createRequire(import.meta.url);
const pdfBrowserGlobals = fileURLToPath(new URL('./scripts/vite/pdfBrowserGlobals.js', import.meta.url));
const pdfBrowserModules = /[/\\]node_modules[/\\](?:pdfmake|pdfkit|png-js|browserify-zlib|readable-stream|process-nextick-args|stream-browserify|util|assert)[/\\]/;
// PDFKit uses the same in-memory file system as pdfmake's browser entry.
const pdfBrowserAliases = {
  assert: require.resolve('assert/'),
  buffer: require.resolve('buffer/'),
  events: require.resolve('events/'),
  fs: require.resolve('pdfmake/src/virtual-fs.js'),
  process: require.resolve('process/browser.js'),
  stream: require.resolve('stream-browserify'),
  string_decoder: require.resolve('string_decoder/'),
  util: require.resolve('util/'),
  zlib: require.resolve('browserify-zlib')
};

function collectStaticModules(roots: string[], getModuleInfo: (id: string) => { importedIds: readonly string[] } | null) {
  const modules = new Set(roots);
  for (const id of modules) {
    for (const dependency of getModuleInfo(id)?.importedIds ?? []) modules.add(dependency);
  }
  return modules;
}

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
          const isLargeJavaScriptAsset = entry.type === 'asset' && /\.m?js$/.test(fileName) && source.length >= 500_000;
          const brotli = brotliCompressSync(source, {
            params: { [constants.BROTLI_PARAM_QUALITY]: isLargeJavaScriptAsset ? 11 : 5 }
          });
          const gzip = gzipSync(source, isLargeJavaScriptAsset ? { level: constants.Z_BEST_COMPRESSION } : undefined);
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

  let manualChunkNames: Map<string, string> | undefined;
  return {
    plugins: [tailwindcss(), react(), precompressAssets()],
    resolve: {
      alias: Object.entries(pdfBrowserAliases).map(([name, replacement]) => ({
        find: new RegExp(`^(?:node:)?${name}$`),
        replacement
      }))
    },
    optimizeDeps: {
      include: ['pdfmake/src/browser-extensions/index.js'],
      esbuildOptions: {
        inject: [pdfBrowserGlobals],
        plugins: [{
          name: 'pdf-browser-globals',
          setup(build) {
            // Vite's dependency scan treats non-entry files as external.
            build.onResolve({ filter: /[/\\]pdfBrowserGlobals\.js$/ }, ({ path }) =>
              path === pdfBrowserGlobals ? { path } : undefined);
          }
        }]
      }
    },
    server: {
      host: '127.0.0.1',
      port: frontendPort,
      strictPort: true,
      proxy: {
        '^/admin(?:/|[?]|$)': { target: `http://${proxyAddress}:${backendPort}` },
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
        plugins: [inject({
          include: pdfBrowserModules,
          Buffer: [pdfBrowserGlobals, 'Buffer'],
          process: [pdfBrowserGlobals, 'process']
        })],
        output: {
          onlyExplicitManualChunks: true,
          manualChunks(id, { getModuleIds, getModuleInfo }) {
            if (!manualChunkNames) {
              const chunks = new Map<string, string>();
              const ids = [...getModuleIds()];
              const staticModules = (file: string) => collectStaticModules(ids.filter(id => id.endsWith(file)), getModuleInfo);
              const assign = (name: string, modules: Iterable<string>) => {
                for (const moduleId of modules) {
                  // The Lucide barrel imports every icon. Keep icon placement
                  // tied to the exports used by each route.
                  if (!moduleId.includes('/node_modules/lucide-react/dist/esm/icons/') && !chunks.has(moduleId)) {
                    chunks.set(moduleId, name);
                  }
                }
              };
              const shell = collectStaticModules(ids.filter(id => getModuleInfo(id)?.isEntry), getModuleInfo);
              const workspace = staticModules('/frontend/AuthenticatedWorkspace.tsx');
              const publicViewer = staticModules('/features/public-sharing/PublicBoardViewer.tsx');
              const quickNotes = staticModules('/features/quick-notes/QuickNotesCapture.tsx');

              // Assign shared dependencies first so a feature chunk cannot make
              // a larger route load just to reuse a small module.
              assign('app-shell', shell);
              assign('quick-notes-shared', [...quickNotes].filter(id => workspace.has(id) || publicViewer.has(id)));
              assign('board-card-support', staticModules('/cards/comment/tool.ts'));
              assign('board-card-support', staticModules('/cards/table/tool.ts'));
              assign('board-cards', staticModules('/frontend/tools/registry.tsx'));
              assign('shared-canvas', [...publicViewer].filter(id => workspace.has(id)));
              assign('board-sync', staticModules('/frontend/hooks/useOperationCoordinator.ts'));
              assign('canvas-gestures', staticModules('/frontend/hooks/usePointerInteractions.ts'));
              assign('canvas-gestures', staticModules('/features/boards/useCrossBoardDrag.ts'));
              assign('canvas-gestures', staticModules('/features/boards/useBoardItemDrop.ts'));
              assign('board-copy', staticModules('/features/boards/useBoardCopyCommands.ts'));
              assign('workspace-keyboard', staticModules('/frontend/hooks/useBoardKeyboardShortcuts.ts'));
              assign('workspace-keyboard', staticModules('/frontend/hooks/useBoardUtilityShortcuts.ts'));
              assign('workspace-keyboard', staticModules('/cards/column/useKeyboardRowReorder.ts'));
              assign('workspace-selection', staticModules('/features/boards/useWorkspaceSelectionActions.ts'));
              assign('workspace-draft-recovery', staticModules('/features/notes/EditorDraftRecoveryContext.tsx'));
              assign('workspace-board-state', staticModules('/frontend/hooks/useBoardData.ts'));
              assign('workspace-board-state', staticModules('/features/trash/useBoardTrash.ts'));
              assign('workspace-board-state', staticModules('/features/templates/useBoardTemplates.ts'));
              assign('workspace-navigation', staticModules('/features/search/useSearchNavigation.ts'));
              assign('workspace-navigation', staticModules('/cards/file/useFilePreviewNavigation.ts'));
              assign('workspace-actions', staticModules('/frontend/workspace/useWorkspaceUploads.ts'));
              assign('workspace-actions', staticModules('/frontend/features/boards/useMoveToBoard.ts'));
              assign('workspace-actions', staticModules('/frontend/hooks/useItemActions.ts'));
              assign('workspace-actions', staticModules('/frontend/hooks/useAddAnotherItem.ts'));
              assign('workspace-actions', staticModules('/frontend/features/boards/useBoardReferenceToolbarDrop.ts'));
              for (const hook of ['ToolbarCreation', 'ToolbarHover', 'ToolbarDwell', 'CardActions', 'Appearance', 'Labels', 'CardPresentation', 'Drawing']) {
                assign('workspace-actions', staticModules(`/frontend/workspace/useWorkspace${hook}.ts`));
              }
              for (const hook of ['Navigation', 'NavigationGuard', 'Notifications', 'SearchNavigation', 'SearchPalette', 'SettingsNavigation']) {
                assign('workspace-navigation', staticModules(`/frontend/workspace/useWorkspace${hook}.ts`));
              }
              assign('pdf-compression', staticModules('/node_modules/browserify-zlib/lib/index.js'));
              assign('pdf-compression', staticModules('/node_modules/brotli/decompress.js'));
              assign('pdf-font-engine', staticModules('/node_modules/fontkit/dist/browser-module.mjs'));
              assign('pdf-writer', staticModules('/node_modules/pdfkit/js/pdfkit.es.js'));
              assign('pdf-layout', staticModules('/node_modules/pdfmake/src/browser-extensions/index.js'));
              manualChunkNames = chunks;
            }
            if (id === '\0commonjsHelpers.js' || /\/node_modules\/(?:react|react-dom|scheduler)\//.test(id)) return 'react-runtime';
            if (id.endsWith('/node_modules/pdfjs-dist/legacy/build/pdf.mjs')) return 'pdf-viewer-runtime';
            return manualChunkNames.get(id);
          }
        }
      }
    }
  };
});
