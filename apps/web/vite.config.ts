import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

function inlineBuiltCss() {
  return {
    name: 'inline-built-css',
    enforce: 'post' as const,
    apply: 'build' as const,
    generateBundle(
      _opts: unknown,
      bundle: Record<string, { type: string; fileName: string; source: string | Uint8Array }>,
    ) {
      const htmlAsset = bundle['index.html'];
      if (!htmlAsset || typeof htmlAsset.source !== 'string') return;
      let html = htmlAsset.source;
      for (const [key, item] of Object.entries(bundle)) {
        if (item.type === 'asset' && item.fileName.endsWith('.css')) {
          const css = typeof item.source === 'string' ? item.source : '';
          const escaped = item.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const tagRe = new RegExp(`<link[^>]+href=["']/${escaped}["'][^>]*>\\s*`, 'i');
          if (tagRe.test(html)) {
            html = html.replace(tagRe, () => `<style>${css}</style>\n`);
            delete bundle[key];
          }
        }
      }
      htmlAsset.source = html;
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    inlineBuiltCss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Krikbuzz Live — Real-Time Match Centre',
        short_name: 'Krikbuzz',
        description: 'Sub-second live cricket scores, ball-by-ball AI commentary, over predictions & fan chat.',
        theme_color: '#0a0909',
        background_color: '#0a0909',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/matches'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'krikbuzz-api-cache',
              networkTimeoutSeconds: 3,
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:4000',
        ws: true,
      },
    },
  },
});
