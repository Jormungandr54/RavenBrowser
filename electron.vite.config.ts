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
          // Preload for Raven's browser UI (tab strip, toolbar, panels): the full API.
          ui: resolve('src/preload/ui.ts'),
          // Preload for the assistant overlay: only what the chat needs.
          assistant: resolve('src/preload/assistant.ts'),
          // Preload for the workspace window: only its notes.
          workspace: resolve('src/preload/workspace.ts'),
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
          assistant: resolve('src/renderer/assistant/index.html'),
          workspace: resolve('src/renderer/workspace/index.html')
        }
      }
    }
  }
})
