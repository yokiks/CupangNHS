import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react()],
  server: {
    port: parseInt(process.env.PORT || '3000', 10)
  },
  publicDir: 'public',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  // Unit tests (npm run test:unit). Playwright specs in tests/ run separately.
  test: {
    include: ['src/**/*.test.js', 'worker/**/*.test.js'],
    environment: 'node'
  }
})
