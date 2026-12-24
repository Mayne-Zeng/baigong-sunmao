import { sampleService } from './mock/server.ts'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const local = {
  host: '127.0.0.1',
  strictPort: true,
  proxy: { '/internal/': 'http://127.0.0.1:18080', '/api/': 'http://127.0.0.1:18080', '/mcp': 'http://127.0.0.1:18080' },
}

export default defineConfig({
  plugins: [sampleService(), react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { ...local, port: 15173 },
  preview: { ...local, port: 14173 },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts?(x)'], setupFiles: ['./src/test-setup.ts'] },
})
