import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import viteImagemin from 'vite-plugin-imagemin';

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
