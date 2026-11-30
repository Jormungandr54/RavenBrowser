import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

const shared = { '@shared': resolve('src/shared') }

export default defineConfig({
  main: {
    resolve: { alias: shared }
  },
  preload: {
    resolve: { alias: shared },
    build: {
      // Sandboxed preloads can't require() other files, so each preload must be
      // one self-contained bundle with its dependencies inlined.
      isolatedEntries: true,
      externalizeDeps: false,
      rollupOptions: {
        input: {
          // Preload for Raven's own UI (tab strip + assistant).
          ui: resolve('src/preload/ui.ts'),
          // Preload injected into every website (cookie banner rejection).
          page: resolve('src/preload/page.ts')
        }
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias: shared },
    build: {
      rollupOptions: {
        input: {
          chrome: resolve('src/renderer/chrome/index.html'),
          assistant: resolve('src/renderer/assistant/index.html')
        }
      }
    }
  }
})
