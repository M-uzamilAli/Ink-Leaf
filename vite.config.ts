import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { diaryFolder } from './diary-folder'

export default defineConfig({
  // A diary belongs to its address, so it always runs at the same one.
  // The server in `server` may run beside it. Without one, the diary simply stays in this browser.
  server: { port: 5180, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8000' } },
  plugins: [
    react(),
    diaryFolder(),
    VitePWA({
      // A new version waits until the diary is closed, so it never reloads mid-sentence.
      registerType: 'prompt',
      injectRegister: 'auto',
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'] },
      manifest: {
        name: 'Ink-Leaf',
        short_name: 'Ink-Leaf',
        description: 'A diary you can type, draw and keep photos in.',
        display: 'standalone',
        theme_color: '#1D4643',
        background_color: '#C9652F',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
    }),
  ],
})
