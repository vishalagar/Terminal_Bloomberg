import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer'),
        '@shared': resolve('src/shared')
      }
    },
    build: {
      rollupOptions: {
        input: resolve('src/renderer/index.html')
      }
    },
    plugins: [
      react(),
      // Dev-only CSP relaxation. index.html ships a strict production CSP
      // (`script-src 'self'`), but Vite's dev server injects an INLINE
      // React-Refresh/HMR preamble <script> — which `script-src 'self'`
      // blocks, so `@vitejs/plugin-react` can't detect its preamble, throws
      // during module init, and React never mounts (blank dev window). This
      // plugin (`apply: 'serve'` → dev only) rewrites the served HTML's
      // script-src to also allow the inline/eval scripts Vite needs. The
      // production build's HTML is untouched and keeps the strict policy.
      {
        name: 'relax-csp-for-dev',
        apply: 'serve',
        transformIndexHtml(html) {
          return html.replace(
            "script-src 'self'",
            "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
          )
        }
      }
    ]
  }
})
