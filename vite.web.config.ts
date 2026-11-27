// Runs the renderer alone in a normal browser with a mock API (for UI development / screenshots).
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  plugins: [react()],
  server: { port: 5199, strictPort: true, host: '127.0.0.1' }
})
