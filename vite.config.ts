import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// A fully static build: relative asset paths, so the output works from any URL path or static host.
// There is no backend, so no proxy.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 18480, strictPort: true },
  preview: { host: '127.0.0.1', port: 18481, strictPort: true },
  build: { sourcemap: false },
})
