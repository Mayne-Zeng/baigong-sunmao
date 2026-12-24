import { defineConfig } from '@playwright/test'

const dev = process.env.SUNMAO_E2E_DEV === '1'
const baseURL = dev ? 'http://127.0.0.1:15173' : 'http://127.0.0.1:14174'

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL, viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  webServer: {
    command: dev ? 'npm run dev' : 'npm run preview -- --port 14174',
    url: baseURL,
    stdout: process.env.SUNMAO_CONTRACT_LOG === '1' ? 'pipe' : 'ignore',
    reuseExistingServer: dev,
  },
})
