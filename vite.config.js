import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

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
        background_color: '#eceff2',
        theme_color: '#22252a',
        categories: ['fitness', 'social', 'games'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,woff2,svg}'],
        navigateFallback: '/index.html',
        // The API and proof videos always go to the network.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
