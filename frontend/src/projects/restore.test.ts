// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { workspace } from '../../mock/work'
import { projectDelivery } from '../../mock/projectDelivery'
import { buildArchive, type Package } from './assetArchive'
import type { ProjectFile } from './model'

function setup() {
  const db = workspace()
  const project = db.projects.list[0]!
  const owner = db.people.find((a) => a.id === project.owner)!
  const release = db.releases.find((r) => r.releaseId === project.refs[0])!
  const e = db.editions.find((e) => e.id === release.draftId)!
  const pkg: Package = {
    product: '受理',
    productId: e.productId,
    releaseId: release.releaseId,
    version: e.version,
    manifestRef: e.manifestRef,
    capabilities: db.definitions.filter((d) => e.capabilities.some((c) => c.capabilityId === d.id)),
    edges: e.edges,
    code: e.code,
    pins: e.pins,
    standards: [],
  }
  const file = Buffer.from([0, 0xff, 0x10, 0x20])
  const attached: ProjectFile = {
    assetId: e.pins[0]!.assetId,
    revision: e.pins[0]!.revision,
    projectPath: '.agents/skills/fixture/assets/original.bin',
    sourceRef: e.code[0]!.commitRef.padEnd(40, '0'),
    executable: false,
    sha256: createHash('sha256').update(file).digest('hex'),
    content: file.toString('base64'),
  }
  db.deliveryFiles = [attached, { ...attached, assetId: 'outside', projectPath: 'tools/unknown' }]
  const input = { actor: owner.id, instance: project.instanceId, refs: project.refs.join('~') }
  const snapshot = projectDelivery(db, owner, project.id, input)
  const originals = new Map(snapshot.originals.map((a) => [a.id, a]))
  return { db, owner, project, input, pkg, snapshot, originals, file, attached }
}

it('仅取当前绑定、有权的固定原件，拒绝失权、失效和复用旧实例', () => {
  const { db, owner, project, input, snapshot, attached } = setup()
  expect(snapshot.files).toEqual([attached])
  expect(
    snapshot.originals.find((a) => a.id === 'order-retry-test')?.revisions.map((r) => r.revision),
  ).toEqual(['1.0'])
  expect(() => projectDelivery(db, owner, project.id, { ...input, instance: 'other' })).toThrow()
  const member = db.people.find((a) => a.id === 'member')!
  expect(() => projectDelivery(db, member, project.id, { ...input, actor: member.id })).toThrow()
  db.assets.find((a) => a.id === attached.assetId)!.revisions[0]!.blocked = true
  expect(() => projectDelivery(db, owner, project.id, input)).toThrow()
})

it('恢复原项目树、原始字节和可查清单，可重入且全量预检阻止覆盖、链接穿越或残包', async () => {
  const { project, pkg, originals, snapshot, file, attached } = setup()
  const archive = await buildArchive(project, [pkg], originals, snapshot.files)
  const files = unzipSync(new Uint8Array(await archive.blob.arrayBuffer()))
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'restore-'))
  const root = join(base, 'bundle')
  const target = join(base, 'target')
  const run = (action: string, dir = target) =>
    spawnSync(process.execPath, ['restore.mjs', action, dir], { cwd: root, encoding: 'utf8' })
  try {
    for (const [name, data] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true })
      writeFileSync(join(root, name), data)
    }
    expect(run('--check').status).toBe(0)
    expect(existsSync(target)).toBe(false)
    expect(run('--apply').status).toBe(0)
    expect(readFileSync(join(target, attached.projectPath))).toEqual(file)
    expect(run('--verify').status).toBe(0)
    expect(run('--apply').stdout).toContain('已还原 0 个文件')
    const query = spawnSync(process.execPath, ['.sunmao/lookup.mjs', 'order-retry'], {
      cwd: target,
      encoding: 'utf8',
    })
    expect(query.status).toBe(0)
    expect(query.stdout).toContain('订单续办')
    const local = join(target, attached.projectPath)
    writeFileSync(local, '本地变更')
    rmSync(join(target, '.sunmao/manifest.json'))
    expect(run('--apply').status).not.toBe(0)
    expect(readFileSync(local, 'utf8')).toBe('本地变更')
    expect(existsSync(join(target, '.sunmao/manifest.json'))).toBe(false)
    const links = join(base, 'linked')
    mkdirSync(links)
    symlinkSync(target, join(links, '.agents'), 'junction')
    expect(run('--apply', links).status).not.toBe(0)
    expect(existsSync(join(links, 'knowledges'))).toBe(false)
    writeFileSync(join(root, 'project', attached.projectPath), '原包已损坏')
    const clean = join(base, 'clean')
    expect(run('--apply', clean).status).not.toBe(0)
    expect(existsSync(clean)).toBe(false)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

it('源文件身份、固定提交和散列必须一致，拒绝未经登记的路径', async () => {
  const { project, pkg, originals, attached } = setup()
  for (const change of [
    { assetId: 'unbound' },
    { revision: '9.9' },
    { sha256: 'mismatch' },
    { sourceRef: 'f'.repeat(40) },
    { projectPath: '.git/config' },
    { projectPath: '.agents/../local' },
    { projectPath: 'tools/.env.local' },
  ]) {
    await expect(buildArchive(project, [pkg], originals, [{ ...attached, ...change }])).rejects.toThrow()
  }
})
