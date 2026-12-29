import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  define: { __BUILD__: JSON.stringify((process.env.COMMIT_REF || 'local').slice(0, 7)) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-terracotta-192.png', 'icon-terracotta-512.png'],
      manifest: {
        name: 'Shopping List',
        short_name: 'Shopping',
        description: 'Shared shopping list with predictions, receipts and spending insights.',
        theme_color: '#fff3e6',
        background_color: '#fff3e6',
        display: 'standalone',
        start_url: '/',
        // Lists the installed app in Android's Share menu for photos and PDFs of receipts.
        share_target: {
          action: '/share-receipt',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { title: 'title', text: 'text', files: [{ name: 'receipt', accept: ['image/*', 'application/pdf', '.pdf'] }] },
        },
        icons: [
          { src: '/icon-terracotta-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-terracotta-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-terracotta-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { importScripts: ['/share-target-sw.js'], navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/\.netlify\//, /^\/\.well-known\//, /^\/privacy/, /^\/delete-account/, /^\/contact/, /^\/share-receipt/, /^\/shopping-list-guide\.pdf$/], maximumFileSizeToCacheInBytes: 4 * 1024 * 1024, globIgnores: ['**/shopping-list-guide.pdf', '**/node_modules/**/*', '**/heic2any-*.js', '**/pdf-*.js', '**/pdf.worker*'] },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: { output: { manualChunks: (id) => (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase') ? 'firebase' : id.includes('chart.js') ? 'charts' : undefined) } },
  },
  test: { include: ['src/**/*.test.js', 'netlify/**/*.test.js'] },
});
