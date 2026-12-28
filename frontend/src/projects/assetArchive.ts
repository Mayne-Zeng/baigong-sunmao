import { strToU8, zipSync } from 'fflate'
import { kinds, type Definition, type Edition, type Kind, type Pin } from '@/product/model'
import type { DeliveryOriginal, Project, ProjectFile } from './model'
import { inventory } from './inventory'
import restore from './restore.mjs?raw'
import lookup from './lookup.mjs?raw'

export type Package = {
  productId: string
  product: string
  version: string
  releaseId: string
  manifestRef: string
  publicAssets?: string[]
  capabilities: Definition[]
  standards: { standardId: string; name: string; revision: string; text: string }[]
  edges: Edition['edges']
  pins: Pin[]
  code: Edition['code']
}

const folders: Record<Kind, string> = {
  knowledge: 'knowledges/sunmao/knowledge',
  model: 'knowledges/sunmao/models',
  spec: 'specs/_baselines/sunmao',
  rule: '.agents/rules/sunmao',
  skill: '.agents/skills',
  test: 'tests/sunmao',
  agent: '.agents/agents/sunmao',
  tool: 'tools/sunmao',
}

function label(text: string) {
  return (
    Array.from(text.normalize('NFC').replace(/[^\p{L}\p{N}._-]+/gu, '-'))
      .slice(0, 45)
      .join('')
      .replace(/[.]+$/, '') || 'asset'
  )
}
function requireValid(value: unknown): asserts value {
  if (!value) throw new Error('无法核对整版资产')
}

export function fixedAssets(packages: Package[]) {
  const assets = new Map<string, { revision: string; uses: { releaseId: string; capabilityId: string }[] }>()
  for (const pkg of packages) {
    requireValid(pkg.pins.length && pkg.capabilities.length)
    const capabilities = new Set(pkg.capabilities.map((c) => c.id))
    for (const pin of pkg.pins) {
      const ref = assets.get(pin.assetId) ?? { revision: pin.revision, uses: [] }
      requireValid(
        ref.revision === pin.revision && (pin.uses.length || pkg.publicAssets?.includes(pin.assetId)),
      )
      for (const use of pin.uses) {
        requireValid(capabilities.has(use.capabilityId))
        ref.uses.push({ releaseId: pkg.releaseId, capabilityId: use.capabilityId })
      }
      assets.set(pin.assetId, ref)
    }
  }
  return assets
}

type ArchiveFile = {
  path: string
  projectPath: string
  sha256: string
  bytes: number
  executable: boolean
  origin: 'original' | 'registered' | 'generated'
  sourceRef?: string
}
type AssetEntry = {
  id: string
  name: string
  category: Kind
  revision: string
  uses: { releaseId: string; capabilityId: string }[]
  dependencies: { assetId: string; revision: string; kind: string }[]
  files: ArchiveFile[]
}
export type Inventory = {
  format: 'sunmao.project.v1'
  project: Pick<Project, 'name' | 'id'>
  packages: Package[]
  assets: AssetEntry[]
  support: ArchiveFile[]
}

async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice())
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function buildArchive(
  project: Pick<Project, 'name' | 'id'>,
  packages: Package[],
  originals: Map<string, DeliveryOriginal>,
  nativeFiles: ProjectFile[] = [],
) {
  const zip: Record<string, Uint8Array> = Object.create(null)
  const seen = new Set<string>(['.sunmao/manifest.json'])
  const directories = new Set<string>()
  async function store(
    projectPath: string,
    bytes: Uint8Array,
    origin: ArchiveFile['origin'],
    native?: ProjectFile,
  ): Promise<ArchiveFile> {
    const parts = projectPath.toLowerCase().split('/')
    requireValid(
      ['.agents', 'specs', 'knowledges', 'tests', 'tools', '.sunmao'].includes(parts[0]!) && parts.length > 1,
    )
    let parent = ''
    for (const part of parts) {
      requireValid(
        /^[a-z0-9._一-龥-]+$/.test(part) &&
          !part.endsWith('.') &&
          !/^(\.git|\.env|con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part),
      )
      if (parent) directories.add(parent)
      parent = parent ? parent + '/' + part : part
      requireValid(!seen.has(parent))
    }
    requireValid(!directories.has(parent))
    seen.add(parent)
    const sha256 = await digest(bytes)
    requireValid(!native || native.sha256 === sha256)
    const path = 'project/' + projectPath
    zip[path] = bytes
    return {
      path,
      projectPath,
      bytes: bytes.length,
      sha256,
      origin,
      executable: native?.executable ?? false,
      sourceRef: native?.sourceRef,
    }
  }
  const assets: AssetEntry[] = []
  const pins = fixedAssets(packages)
  requireValid(pins.size > 0)
  for (const [id, { revision, uses }] of pins) {
    const asset = originals.get(id)
    const sealed = asset?.revisions.find((r) => r.revision === revision)
    requireValid(
      asset?.id === id &&
        Object.hasOwn(kinds, asset.category) &&
        sealed &&
        !sealed.blocked &&
        !sealed.offline,
    )
    const { name, category } = asset
    const dependencies = (sealed.dependencies ?? []).map(({ assetId, revision, kind = '运行必需' }) => {
      requireValid(kind === '说明引用' || pins.get(assetId)?.revision === revision)
      return { assetId, revision, kind }
    })
    const slug =
      'sunmao-' +
      id
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 56)
        .replace(/-+$/, '')
    const dir = folders[category] + '/' + (category === 'skill' ? slug : id) + '/'
    const row: AssetEntry = { id, name, category, revision, uses, dependencies, files: [] }
    // An imported native directory is already a complete artifact. Never synthesize a second skill beside it.
    const originalFiles = nativeFiles.filter((f) => f.assetId === id && f.revision === revision)
    const nativeSkill =
      category === 'skill' &&
      originalFiles.some((f) => /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(f.projectPath))
    if (!nativeSkill) {
      for (const file of [{ path: 'index.md', body: sealed.body }, ...(sealed.files ?? [])]) {
        requireValid(file.body?.trim())
        row.files.push(await store(dir + file.path, strToU8(file.body), 'registered'))
      }
    }
    assets.push(row)
  }
  for (const source of nativeFiles) {
    const row = assets.find((a) => a.id === source.assetId && a.revision === source.revision)
    requireValid(
      row &&
        /^[a-f0-9]{40,64}$/.test(source.sourceRef) &&
        packages.some(
          (pkg) =>
            (row.uses.some((u) => u.releaseId === pkg.releaseId) || pkg.publicAssets?.includes(row.id)) &&
            pkg.code.some((c) => c.commitRef.length >= 7 && source.sourceRef.startsWith(c.commitRef)),
        ),
    )
    const bytes = Uint8Array.from(atob(source.content), (c) => c.charCodeAt(0))
    row.files.push(await store(source.projectPath, bytes, 'original', source))
  }
  const support = [await store('.sunmao/lookup.mjs', strToU8(lookup), 'generated')]
  const manifest: Inventory = {
    format: 'sunmao.project.v1',
    project: { id: project.id, name: project.name },
    packages,
    assets,
    support,
  }
  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2) + '\n')
  zip['manifest.json'] = manifestBytes
  zip['project/.sunmao/manifest.json'] = manifestBytes
  zip['restore.mjs'] = strToU8(restore.replace('__SUNMAO_MANIFEST_SHA256__', await digest(manifestBytes)))
  zip['资产清单.html'] = strToU8(inventory(manifest))
  const filename = label(project.name) + '-' + label(packages.map((p) => p.version).join('+')) + '-资产包.zip'
  const bytes = zipSync(zip, { level: 6 })
  return { filename, count: assets.length, blob: new Blob([bytes.slice()], { type: 'application/zip' }) }
}
