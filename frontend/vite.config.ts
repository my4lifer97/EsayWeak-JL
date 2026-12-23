/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync } from 'node:fs'

// Read, not imported: this config is type-checked with node16 module resolution.
const BRAND_NAME = /BRAND_NAME = '([^']+)'/.exec(readFileSync('src/lib/brand.ts', 'utf8'))![1]

// The phone app offers notifications only when its Firebase file (gitignored) is there: src/app/push.ts.
if (existsSync('android/app/google-services.json')) process.env.VITE_PUSH = '1'

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    // index.html's <title> is the one place outside src/ that shows the product name.
    { name: 'brand-title', transformIndexHtml: html => html.replace('%BRAND_NAME%', BRAND_NAME) },
    // `--mode app` builds the phone app (src/app) instead of the website: same index.html, other
    // entry, and without the website's web fonts (the app carries its own, so it opens offline).
    ...(mode === 'app' ? [{
      name: 'app-entry',
      transformIndexHtml: {
        order: 'pre' as const,
        handler: (html: string) => html.replace('/src/main.tsx', '/src/app/main.tsx').replace(/\s*<link[^>]*fonts\.g[^>]*>/g, '')
          // The background is right from the first frame, before the app's own code has loaded.
          .replace('</head>', `  <script>document.documentElement.classList.toggle('dark', (localStorage.getItem('theme') || 'dark') === 'dark')</script>
    <style>html { background: #f5f0ea } html.dark { background: #121110 }</style>
  </head>`),
      },
    }] : []),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:5280',
    },
    // Vite blocks unrecognized Host headers by default (DNS-rebinding protection). Allow
    // ngrok's tunnel domains for local testing against Twilio, which needs a public HTTPS URL.
    allowedHosts: ['.ngrok-free.dev', '.ngrok-free.app'],
  },
  build: {
    rollupOptions: {
      output: {
        // Libraries change far less often than our code, so in their own file they stay cached
        // across deploys. Owner/platform-admin pages are split off separately (App.tsx, lazyPage).
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query', 'axios', 'date-fns'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // e2e/ holds Playwright specs (also *.spec.ts) — vitest's default glob would otherwise
    // pick them up too and collide with Playwright's own `test` global.
    exclude: ['**/node_modules/**', '**/e2e/**'],
  },
}))
