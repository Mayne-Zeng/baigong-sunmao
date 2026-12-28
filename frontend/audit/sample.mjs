import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { strict as assert } from 'node:assert'

const out = resolve('../docs/roadmap/mf/page-audit')
mkdirSync(out, { recursive: true })
mkdirSync('../.local', { recursive: true })
const work = mkdtempSync(resolve('../.local/sample-audit.'))
const test = spawnSync('npm', ['run', 'test:e2e', '--', '--config', 'audit/unified.mts', '--reporter=line'], {
  env: { ...process.env, PC_SAMPLE_RESULTS: work },
  stdio: 'inherit',
})
if (test.status !== 0) process.exit(test.status ?? 1)
const load = (name) => JSON.parse(readFileSync(join(work, name + '.json'), 'utf8'))
const list = (prefix, n) => Array.from({ length: n }, (_, k) => load(prefix + k)).flat()
const features = list('features', 4),
  records = list('records', 15)
assert.deepEqual(
  features.map((f) => f.name),
  load('domains'),
)
assert.equal(features.length, 44)
assert.equal(records.length, 104)
assert.equal(new Set(records.map((r) => r.name + ' / ' + r.category)).size, 104)
for (const name of ['reader', 'library', 'center', 'form', 'editor'])
  copyFileSync(join(work, name + '.png'), join(out, name + '.png'))
writeFileSync(
  join(out, 'sample.json'),
  JSON.stringify(
    {
      date: new Date().toLocaleDateString('sv-SE'),
      product: '统一工作台 V1.0',
      status: 'passed',
      features,
      records,
    },
    null,
    2,
  ) + '\n',
)
