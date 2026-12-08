import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// A fully static build: relative asset paths, so the output works from any URL path or static host.
// There is no backend, so no proxy.
// `--mode fixture` builds the test variant: the same app, seeded with the small fictional fixture diary instead of the
// personal archive, so automated tests never depend on (or modify) the owner's content.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  define: { __DEMO_FIXTURE__: JSON.stringify(mode === 'fixture') },
  server: { host: '127.0.0.1', port: 18480, strictPort: true },
  preview: { host: '127.0.0.1', port: 18481, strictPort: true },
  build: { sourcemap: false, outDir: mode === 'fixture' ? 'dist-fixture' : 'dist' },
}))
