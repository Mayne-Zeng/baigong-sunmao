// Optional local example only. The normal verification command uses its own isolated server.
export default {
  testDir: import.meta.dirname,
  testMatch: 'unified.spec.ts',
  outputDir: process.env.PC_SAMPLE_RESULTS + '/results',
  workers: 2,
  use: { baseURL: 'http://127.0.0.1:15178', viewport: { width: 1440, height: 900 } },
}
