import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:14174'

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL, viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run preview -- --port 14174',
    url: baseURL,
    reuseExistingServer: false,
  },
})
