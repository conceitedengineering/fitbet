import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';
import { cpSync, mkdirSync } from 'node:fs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// Serves MediaPipe's WebAssembly runtime from Fitbet itself, so pose tracking
// doesn't depend on a third-party CDN. Copied into web/public (git-ignored).
const copyMediapipe = {
  name: 'copy-mediapipe-wasm',
  buildStart() {
    const from = here('./node_modules/@mediapipe/tasks-vision/wasm/');
    const to = here('./web/public/mediapipe/');
    mkdirSync(to, { recursive: true });
    for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) cpSync(from + f, to + f);
  },
};

export default defineConfig({
  root: here('./web'),
  resolve: {
    alias: {
      '@': here('./web/src'),
      '@shared': here('./shared'),
    },
  },
  build: { outDir: here('./web/dist'), emptyOutDir: true },
  server: {
    // `npm run dev:web` serves the UI on 5173 and sends API calls to `wrangler dev` on 8787.
    proxy: { '/api': { target: 'http://localhost:8787', ws: true } },
  },
  plugins: [
    copyMediapipe,
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'fonts/*.woff2'],
      manifest: {
        id: '/',
        name: 'Fitbet',
        short_name: 'Fitbet',
        description: 'Bet on yes or no questions with your friends. Stake push-ups, not money, and pay up on video.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#eef1f5',
        theme_color: '#eef1f5',
        categories: ['fitness', 'social', 'games'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,woff2,svg}'],
        // Pose tracking files are big and only some people need them, so they're
        // cached the first time they're used instead of on install.
        globIgnores: ['mediapipe/**', '**/vision_bundle*'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/mediapipe/') || url.href.includes('pose_landmarker'),
            handler: 'CacheFirst',
            options: { cacheName: 'pose-model', expiration: { maxEntries: 6 } },
          },
        ],
        navigateFallback: '/index.html',
        // The API and proof videos always go to the network.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
