import { sampleService } from './mock/server.ts'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const target = 'http://127.0.0.1:' + (process.env.SUNMAO_BACKEND_PORT || '18080')
const local = {
  host: '127.0.0.1',
  strictPort: true,
  proxy: { '/internal/': target, '/api/': target, '/mcp': target },
}

export default defineConfig(({ mode }) => ({
  define: { __IDENTITY__: JSON.stringify(mode === 'identity') },
  plugins: [mode !== 'identity' && sampleService(), react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { ...local, port: 15173 },
  preview: { ...local, port: 14173 },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts?(x)'], setupFiles: ['./src/test-setup.ts'] },
}))
