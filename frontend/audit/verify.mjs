// Run from frontend. Keep the normal preview server and the existing timeouts.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const cases = Object.values(JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8')))
const escapeName = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const pattern = '(?:' + cases.map(([, t]) => escapeName(t)).join('|') + ')$'
const files = [...new Set(cases.map(([x]) => x + '.spec.ts'))]
const args = [
  'run',
  'test:e2e',
  '--',
  ...files,
  '--grep',
  pattern,
  '--workers=3',
  '--reporter=line,./audit/receipt.cjs',
]
if (process.env.PC_TEST_CONFIG) args.push('--config', process.env.PC_TEST_CONFIG)
const result = spawnSync('npm', args, { stdio: 'inherit', env: { ...process.env, SUNMAO_E2E_DEV: '0' } })
process.exitCode = result.status ?? 1
