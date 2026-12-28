// Standalone lookup for an installed project. It never runs the listed files.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const manifest = JSON.parse(readFileSync(new URL('manifest.json', import.meta.url), 'utf8'))
const query = process.argv.slice(2).join(' ').trim().toLowerCase()
let hits = 0
for (const pkg of manifest.packages) {
  const shared = new Set(pkg.publicAssets ?? [])
  const sections = shared.size
    ? [{ id: '@public', name: '公共资产', domain: '产品' }, ...pkg.capabilities]
    : pkg.capabilities
  for (const cap of sections) {
    if (query && ![cap.id, cap.name, cap.domain].some((v) => v.toLowerCase().includes(query))) continue
    const pins = pkg.pins.filter((pin) =>
      cap.id === '@public' ? shared.has(pin.assetId) : pin.uses.some((u) => u.capabilityId === cap.id),
    )
    console.log(pkg.product, pkg.version, cap.domain, cap.name, cap.id, pins.length + ' 份资产')
    hits++
    if (!query) continue
    for (const pin of pins) {
      const asset = manifest.assets.find((a) => a.id === pin.assetId && a.revision === pin.revision)
      if (!asset) throw Error('缺少固定修订 ' + pin.assetId)
      console.log(' ', asset.category, asset.name, asset.revision)
      for (const file of asset.files) {
        const bytes = readFileSync(new URL('../' + file.projectPath, import.meta.url))
        if (createHash('sha256').update(bytes).digest('hex') !== file.sha256)
          throw Error('文件已变更 ' + file.projectPath)
        console.log('    ' + file.projectPath)
      }
    }
  }
}
if (!hits) {
  console.error('未匹配到能力')
  process.exitCode = 1
}
