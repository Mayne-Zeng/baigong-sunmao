import { matchesManifest, matchesProduct, type Edition, type Product, type Release } from '@/product/model'
import { request, sample, unavailable } from '@/shared/api'
import type { Navigation } from '@/shared/navigation'
import type * as Wire from '@/shared/wire'
import type { PackageView } from '@/studio/model'
import { buildArchive, fixedAssets, type Package } from './assetArchive'
import type { Project, DeliverySnapshot } from './model'

async function verifyBinding(project: Project, actor: string, signal: AbortSignal) {
  const [session, current, nav] = await Promise.all([
    request<Wire.Session>('session', { signal }),
    request<Wire.Project>('projects/' + project.id, { signal }),
    sample<Navigation>('navigation', { signal }),
  ])
  const bindings = nav.projects.find((p) => p.id === project.id)?.bindings
  if (
    session.state !== 'authenticated' ||
    session.personId !== actor ||
    current.id !== project.id ||
    current.name !== project.name ||
    !bindings ||
    !bindings.length ||
    bindings.length !== project.refs.length ||
    current.scopes.length !== bindings.length ||
    bindings.some((b, i) => b.releaseId !== project.refs[i] || current.scopes[i]?.id !== b.releaseId) ||
    bindings.map((b) => b.version).join(' + ') !== project.target
  )
    unavailable()
  return bindings.map((binding) => {
    const product = nav.products.find((p) => p.id === binding.productId)
    const row = product?.releases.find((r) => r.id === binding.releaseId)
    if (!row?.info || row.label !== binding.version) unavailable()
    return { ...binding, name: row.info.name, pins: row.pins, capabilities: row.capabilities }
  })
}

function checkScope(binding: Awaited<ReturnType<typeof verifyBinding>>[number], pkg: Package) {
  const pins = new Map(binding.pins.map((p) => [p.id, p.revision]))
  if (
    binding.productId !== pkg.productId ||
    binding.releaseId !== pkg.releaseId ||
    binding.version !== pkg.version ||
    pins.size !== pkg.pins.length ||
    pkg.pins.some((p) => pins.get(p.assetId) !== p.revision) ||
    binding.capabilities.length !== pkg.capabilities.length ||
    pkg.capabilities.some((c) => !binding.capabilities.includes(c.id))
  )
    unavailable()
}

export async function downloadAssets(
  project: Project,
  actor: string,
  csrfToken: string,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
) {
  if (project.mode !== '整版') unavailable()
  const bindings = await verifyBinding(project, actor, signal)
  const packages: Package[] = []
  for (const binding of bindings) {
    const { productId, releaseId, version, name } = binding
    const [product, release, edition] = await Promise.all([
      request<Product>('products/' + productId, { signal }),
      request<Release>('releases/' + releaseId, { signal }),
      request<Edition>('releases/' + releaseId + '/manifest', { signal }),
    ])
    if (
      !matchesProduct(product, binding, release) ||
      !matchesManifest(release, edition) ||
      release.version !== version
    )
      unavailable()
    const view = await sample<PackageView>('packages/' + edition.id, { signal })
    if (
      view.published !== releaseId ||
      view.edition.manifestRef !== edition.manifestRef ||
      view.edition.id !== edition.id ||
      view.edition.productId !== productId
    )
      unavailable()
    const capabilities = edition.capabilities.map((c) => {
      const d = view.definitions.find(
        (d) => d.id === c.definitionRef && (d.capabilityId ?? d.id) === c.capabilityId,
      )
      if (!d) unavailable()
      return { id: c.capabilityId, domain: d.domain, name: d.name, statement: d.statement }
    })
    const pkg = {
      productId,
      product: name,
      version,
      releaseId,
      manifestRef: edition.manifestRef,
      capabilities,
      standards: [],
      publicAssets: view.publicAssets,
      pins: edition.pins,
      edges: edition.edges,
      code: edition.code,
    }
    checkScope(binding, pkg)
    packages.push(pkg)
  }

  const pins = fixedAssets(packages)
  progress(0, pins.size)
  const snapshot = await sample<DeliverySnapshot>('project-delivery/' + project.id, {
    method: 'POST',
    headers: { 'X-CSRF-TOKEN': csrfToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ actor, instance: project.instanceId, refs: project.refs.join('~') }),
    signal,
  })
  const originals = new Map(snapshot.originals.map((a) => [a.id, a]))
  if (
    snapshot.projectId !== project.id ||
    snapshot.instance !== project.instanceId ||
    snapshot.refs.join('~') !== project.refs.join('~') ||
    originals.size !== pins.size ||
    snapshot.originals.length !== pins.size ||
    !Array.isArray(snapshot.files)
  )
    unavailable()
  progress(pins.size, pins.size)
  const archive = await buildArchive(project, packages, originals, snapshot.files)
  // A long download can overlap a login change, project rebind or revocation.
  const current = await verifyBinding(project, actor, signal)
  current.forEach((binding, i) => checkScope(binding, packages[i]!))
  signal.throwIfAborted()
  const link = document.createElement('a')
  const url = URL.createObjectURL(archive.blob)
  link.href = url
  link.download = archive.filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  return archive.count
}
