import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { diaryFolder } from './diary-folder'

export default defineConfig({
  // A diary belongs to its address, so it always runs at the same one.
  server: { port: 5180, strictPort: true },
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
        theme_color: '#565A2B',
        background_color: '#DDAAA0',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
    }),
  ],
})
