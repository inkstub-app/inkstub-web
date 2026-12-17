import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        world: resolve(__dirname, 'world/index.html'),
        world3d: resolve(__dirname, 'world3d/index.html'),
      },
    },
  },
})
