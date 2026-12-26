import { cpSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { photoKnowledge } from './scripts/photo-knowledge'

// Serve FlashRaw verbatim, without bundling its optional codecs or scalar WASM.
cpSync('lib/flashraw', 'public/lib/flashraw', {
  recursive: true,
  filter: path => !path.endsWith('/flashraw.wasm'),
})

export default defineConfig({
  root: 'src',
  publicDir: '../public',
  plugins: [
    react(),
    tailwindcss(),
    photoKnowledge(),
    {
      name: 'photograph-assets',
      apply: 'build',
      writeBundle() {
        cpSync('public', 'dist', {
          recursive: true,
          filter: path => !path.endsWith('.jpeg') && !path.endsWith('/flashraw.wasm'),
        })
      },
    },
  ],
  server: { port: 1420, strictPort: true },
  build: {
    target: 'safari16.4',
    outDir: '../dist',
    emptyOutDir: true,
    copyPublicDir: false,
  },
  test: { include: ['**/*.test.ts'] },
})
