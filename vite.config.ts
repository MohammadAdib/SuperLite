import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { ALL_EXTS } from './src/languages'

// Served from https://<user>.github.io/SuperLite/
const base = '/SuperLite/'

/** Puts the stylesheet inside index.html, so the first paint needs a single request. */
const inlineCss = (): Plugin => ({
  name: 'inline-css',
  enforce: 'post',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      return html.replace(/\s*<link rel="stylesheet"[^>]*href="[^"]*\/(assets\/[^"]+\.css)"[^>]*>/, (all, file) => {
        const css = bundle?.[file]
        if (css?.type !== 'asset') return all
        delete bundle![file]
        return `\n    <style>${String(css.source).trim()}</style>`
      })
    },
  },
})

export default defineConfig({
  base,
  build: {
    target: 'es2022',
    rolldownOptions: {
      output: {
        // The editor engine gets a file of its own. Everything imports it, so if it were bundled with the app, every
        // release would rename (and re-download) all the highlighters too.
        codeSplitting: {
          groups: [{ name: 'editor', test: /node_modules[\\/](@codemirror[\\/](state|view|language|commands|search|autocomplete|streamparser)|@lezer[\\/](common|highlight)|@marijn|style-mod|w3c-keyname|crelt)[\\/]/ }],
        },
      },
    },
  },
  plugins: [
    inlineCss(),
    VitePWA({
      // 'prompt' and no generated registration: a new version is only ever applied by the user (see src/update.ts).
      registerType: 'prompt',
      injectRegister: null,
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: {
        globPatterns: ['**/*.{js,html,svg,png,ico}'],
      },
      includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        id: base,
        name: 'SuperLite',
        short_name: 'SuperLite',
        description: 'A super lightweight text and code editor that opens instantly. Tabs, split panes and syntax highlighting; nothing is uploaded.',
        theme_color: '#0a0b10',
        background_color: '#0d0f16',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone'],
        start_url: base,
        scope: base,
        categories: ['productivity', 'utilities', 'developer'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Installed PWA becomes an "Open with…" target for text and code files.
        file_handlers: [{ action: base, accept: { 'text/plain': ALL_EXTS.map((e) => `.${e}`) } }],
        launch_handler: { client_mode: 'focus-existing' },
      },
    }),
  ],
})
