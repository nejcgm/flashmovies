import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import viteImagemin from 'vite-plugin-imagemin';

const IMAGE_EXT = /\.(png|jpe?g|gif|bmp|svg)$/i;
const PWA_ICON = /[/\\]icons[/\\]icon-(192|512)(-maskable)?\.png$/i;

/**
 * Emit one classic /sw.js from the typed policy. Workbox is not used:
 * the worker must not precache index.html.
 */
function emitServiceWorkerPlugin() {
  return {
    name: 'emit-service-worker',
    apply: 'build' as const,
    enforce: 'post' as const,
    closeBundle: {
      order: 'post' as const,
      async handler() {
        const esbuild = (await import('esbuild')) as {
          build(options: {
            entryPoints: string[];
            outfile: string;
            bundle: boolean;
            format: 'iife';
            platform: 'browser';
            target: string;
            legalComments: 'none';
          }): Promise<unknown>;
        };
        await esbuild.build({
          entryPoints: [new URL('./src/pwa/serviceWorker.ts', import.meta.url).pathname],
          outfile: new URL('./dist/sw.js', import.meta.url).pathname,
          bundle: true,
          format: 'iife',
          platform: 'browser',
          target: 'es2020',
          legalComments: 'none',
        });
      },
    },
  };
}

/** Client bundle reads these via import.meta.env. Production must not ship without them. */
export const REQUIRED_PRODUCTION_VITE_ENV = ['VITE_API_KEY', 'VITE_API_URL'] as const;

export type RequiredProductionViteEnv = (typeof REQUIRED_PRODUCTION_VITE_ENV)[number];

/**
 * Production builds (`vite build`, mode production) must have every required
 * VITE_* value. Dev server and other modes return without reading env files.
 * Process env wins over files, matching Vite, so CI variables are the ones inlined.
 */
export function assertProductionViteEnv(command: string, mode: string): void {
  if (command !== 'build' || mode !== 'production') return;

  const fromProcess: Partial<Record<RequiredProductionViteEnv, string>> = {};
  for (const key of REQUIRED_PRODUCTION_VITE_ENV) {
    const value = process.env[key];
    if (value !== undefined) fromProcess[key] = value;
  }

  const fileEnv = loadEnv(mode, process.cwd(), 'VITE_');
  const missing = REQUIRED_PRODUCTION_VITE_ENV.filter((key) => {
    const value = fromProcess[key] ?? fileEnv[key] ?? '';
    return value.trim() === '';
  });

  if (missing.length === 0) return;

  throw new Error(
    `Production build requires non-empty ${REQUIRED_PRODUCTION_VITE_ENV.join(' and ')}. ` +
      `Missing or empty: ${missing.join(', ')}. ` +
      `Set them in apps/web/.env or the process environment before npm run build. ` +
      `VITE_API_KEY is the TMDB Authorization header (requests are sent with no Authorization when it is missing). ` +
      `VITE_API_URL is the API origin (the client falls back to http://localhost:3000 when it is missing).`,
  );
}

export default defineConfig(({ command, mode }) => {
  assertProductionViteEnv(command, mode);

  return {
    plugins: [
      react(),
      viteImagemin({
        filter: (file) => IMAGE_EXT.test(file) && !PWA_ICON.test(file),
        gifsicle: { optimizationLevel: 3, interlaced: true },
        optipng: { optimizationLevel: 5 },
        mozjpeg: { quality: 75, progressive: true },
        pngquant: { quality: [0.6, 0.8], speed: 3 },
        svgo: {
          plugins: [
            { name: 'removeViewBox', active: false },
            { name: 'removeDimensions', active: true },
            { name: 'convertShapeToPath', active: true },
          ],
        },
        webp: { quality: 75 },
      }),
      emitServiceWorkerPlugin(),
    ],
    resolve: {
      alias: {
        '@': '/src',
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            router: ['react-router-dom'],
            // The chunk name is part of the URL. The previous `utils-*.js`
            // name is cached as HTML on Cloudflare; the next web deploy has
            // to request a different filename so those browsers refetch.
            axios: ['axios'],
          },
        },
      },
      chunkSizeWarningLimit: 1000,
      assetsDir: 'assets',
      sourcemap: false,
    },
  };
});
