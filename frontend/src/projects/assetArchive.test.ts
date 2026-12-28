// @vitest-environment node
import { createHash } from 'node:crypto'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { asset, useOf } from '../../mock/catalog'
import { buildArchive, fixedAssets, type Inventory, type Package } from './assetArchive'

const project = { id: 'project-a', name: '落地项目' }
function fixture(releaseId = 'first') {
  const item = asset('shared-skill', '核对<规则>', 'skill', '随版内容')
  const original = item.revisions[0]!
  original.files = [{ path: 'scripts/check.js', fileId: 'file-1', body: '原件内的文件' }]
  item.revisions.push({ revision: '1.1', body: '最新内容' })
  item.revision = '1.1'
  item.draft = '草稿'
  const pkg: Package = {
    productId: 'product-' + releaseId,
    releaseId,
    product: '受理',
    version: 'V1.0',
    manifestRef: 'ref-' + releaseId,
    capabilities: [{ id: 'query', name: '查询', domain: '服务', statement: '查询记录' }],
    pins: [{ assetId: item.id, revision: '1.0', uses: [useOf('query', 'skill', item.id)] }],
    edges: [],
    code: [],
    standards: [],
  }
  return { original, pkg, items: new Map([[item.id, item]]) }
}

it('组合项目按修订去重，保留每个版本的用途、原文和相对目录', async () => {
  const { pkg, items } = fixture()
  const archive = await buildArchive(project, [pkg, fixture('second').pkg], items)
  const files = unzipSync(new Uint8Array(await archive.blob.arrayBuffer()))
  const json = strFromU8(files['manifest.json']!)
  const data: Inventory = JSON.parse(json)
  expect(data.assets).toHaveLength(1)
  expect(data.assets[0]?.uses.map((u) => u.releaseId)).toEqual(['first', 'second'])
  const [entry, script] = data.assets[0]!.files
  expect(entry!.path).toMatch(/project\/\.agents\/skills\/.+\/index.md$/)
  expect(strFromU8(files[entry!.path]!)).toBe('随版内容')
  expect(script!.path).toMatch(/\/scripts\/check.js$/)
  expect(strFromU8(files[script!.path]!)).toBe('原件内的文件')
  expect(script!.sha256).toBe(createHash('sha256').update('原件内的文件').digest('hex'))
  expect(json).not.toMatch(/草稿|最新内容|file-1/)
  expect(strFromU8(files['资产清单.html']!)).toContain('核对&lt;规则&gt;')
})

it('组合中的修订冲突、缺件、离线或必要依赖缺失都不能生成残包', async () => {
  const { original, pkg, items } = fixture()
  const other = fixture('second').pkg
  other.pins[0]!.revision = '1.1'
  expect(() => fixedAssets([pkg, other])).toThrow()
  await expect(buildArchive(project, [pkg], new Map())).rejects.toThrow()
  original.offline = true
  await expect(buildArchive(project, [pkg], items)).rejects.toThrow()
  original.offline = false
  original.dependencies = [{ assetId: 'other', revision: '1.0', kind: '验证必需' }]
  await expect(buildArchive(project, [pkg], items)).rejects.toThrow()
  original.dependencies[0]!.kind = '说明引用'
  await expect(buildArchive(project, [pkg], items)).resolves.toMatchObject({ count: 1 })
})

it.each(['../other', '/file', 'one\\two', 'Index.md', 'index.md/file', 'foo/CON.txt'])(
  '拒绝越界、路径冲突或无法解压的文件 %s',
  async (path) => {
    const { original, pkg, items } = fixture()
    original.files![0]!.path = path
    await expect(buildArchive(project, [pkg], items)).rejects.toThrow()
  },
)

it('独立公共原件保持零功能引用，原生技能只交付真实入口，普通空引用仍拒绝', async () => {
  const { pkg, items } = fixture()
  pkg.pins[0]!.uses = []
  expect(() => fixedAssets([pkg])).toThrow()
  pkg.publicAssets = ['shared-skill']
  const entry = await buildArchive(project, [pkg], items)
  const zip = unzipSync(new Uint8Array(await entry.blob.arrayBuffer()))
  expect(Object.keys(zip).filter((p) => p.endsWith('/SKILL.md'))).toEqual([])
  const body = '原生技能正文'
  const raw = Buffer.from(body)
  const ref = 'a'.repeat(40)
  pkg.code = [
    { label: 'repo', module: 'repo', repositoryRef: 'repo', commitRef: ref, adaptationRef: 'default' },
  ]
  const archive = await buildArchive(project, [pkg], items, [
    {
      assetId: 'shared-skill',
      revision: '1.0',
      sourceRef: ref,
      projectPath: '.agents/skills/actual/SKILL.md',
      content: raw.toString('base64'),
      sha256: createHash('sha256').update(raw).digest('hex'),
      executable: false,
    },
  ])
  const files = unzipSync(new Uint8Array(await archive.blob.arrayBuffer()))
  expect(Object.keys(files).filter((p) => p.endsWith('/SKILL.md'))).toEqual([
    'project/.agents/skills/actual/SKILL.md',
  ])
  expect(strFromU8(files['project/.agents/skills/actual/SKILL.md']!)).toBe(body)
})
