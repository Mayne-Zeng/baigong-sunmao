import { projectDelivery } from './projectDelivery.ts'
import { suggestions, historical } from './modelRegistry.ts'
import { settingsOps } from './settings.ts'
import { localPasswords } from './localAccounts.ts'
import { chatView } from './conversation.ts'
import { auxiliary } from '../src/shared/auxiliary.ts'
import { simulate, stream } from './conversation.ts'
import { host, rpc } from './tools.ts'
import { verifyExcerpt } from './verifyExcerpt.ts'
import { originOf } from './imports.ts'
import { parse, match, reject, problemCode, respond, type Binding } from './protocol.ts'
import { handle } from './httpWork.ts'
import { registerReference } from './references.ts'
import { navigation } from './navigation.ts'
import { readableAssets } from './assetHttp.ts'
import { canReadEdition, visibleProducts } from './productInfo.ts'
import { inbox } from './operations.ts'
import { taskView, projectList } from './projects.ts'
import { currentPreview, packageView } from './edition.ts'
import { topics } from '../src/product/model.ts'
import type { Plugin, Connect } from 'vite'
import {
  workspace,
  session,
  work,
  execute,
  audit,
  check,
  need,
  replayAllowed,
  type Workspace,
} from './work.ts'
import type { Fields, Person } from '../src/work/types.ts'

function read(data: Workspace, a: Person, group: string, id?: string) {
  if (group === 'model-catalog') {
    check(a.admin, '需要管理权限', 'ACCESS_DENIED')
    return suggestions(id)
  }
  if (group === 'registry') {
    check(a.admin, '需要管理权限', 'ACCESS_DENIED')
    return {
      models: data.models.map((m) => ({ ...m, historical: historical(data, m) })),
      providers: data.providers,
    }
  }
  if (group === 'navigation') return navigation(data, a)
  if (group === 'work') return work(data, a)

  if (group === 'assistant' && (a.writer || a.admin)) return chatView(data, a)
  check(a.writer, '已限制访问', 'ACCESS_DENIED')
  if (group === 'code') {
    const e = need(data.editions.find((x) => x.id === id && canReadEdition(data, a, x)))
    return {
      id: e.id,
      entries: e.code.map((pin) => ({
        repositoryRef: pin.repositoryRef,
        commitRef: pin.commitRef,
        path: pin.module + '/version.ts',
        content: '// ' + pin.commitRef + '\nexport const moduleName = ' + JSON.stringify(pin.module),
      })),
    }
  }
  if (group === 'assets') {
    const source = need(readableAssets(data, a).find((x) => x.id === id))
    const item = { ...source, revisions: source.revisions.filter((x) => !x.blocked) }
    return item.owner === a.id
      ? item
      : {
          ...item,
          working: undefined,
          previousRef: undefined,
          draft: undefined,
          restore: undefined,
          draftFiles: undefined,
          restoreFiles: undefined,
        }
  }
  if (group === 'packages') {
    const pkg = packageView(data, need(id))
    const origin = originOf(data, pkg.edition.productId)
    const example = {
      name: '群组样本',
      title: '查询与变更共用一处争议。四人上限是否包含主号？',
      question: '人数口径',
      options: ['一主三副', '一主四副'],
      label: '导入群组样本',
    }
    const batch = data.batches.find((b) => b.id === pkg.review.batchId)
    const allowed = canReadEdition(data, a, pkg.edition)
    if (!allowed) {
      const delegatedIssues = !batch?.revoked && pkg.review.conflicts?.filter((x) => x.recipient === a.id)
      const sample = !batch && pkg.review.delegate === a.id
      check(
        pkg.edition.state === 'editing' && (sample || (delegatedIssues && delegatedIssues.length)),
        '需要产品授权',
        'ACCESS_DENIED',
      )
      const { id: draftId, productId, seq, state, version } = pkg.edition
      return {
        owner: pkg.owner,
        mode: pkg.mode,
        example: sample ? example : undefined,
        delegatedIssues: delegatedIssues || [],
        edition: {
          id: draftId,
          productId,
          seq,
          state,
          version,
          manifestRef: pkg.edition.manifestRef,
          pins: [],
          capabilities: [],
          code: [],
          standards: [],
          edges: [],
        },
        review: {
          author: pkg.review.author,
          delegate: sample ? a.id : undefined,
          sources: sample ? pkg.review.sources : [],
          clauses: [],
          checks: {},
          history: [],
          mandatory: [],
        },
        definitions: [],
        blockers: [],
        impact: [],
      }
    }
    if (a.id !== pkg.owner && pkg.edition.state === 'published') {
      pkg.definitions = pkg.definitions.filter((d) =>
        pkg.edition.capabilities.some((c) => c.definitionRef === d.id),
      )
    }
    if (batch && a.id !== pkg.owner) {
      return {
        ...pkg,
        delegatedIssues: pkg.review.conflicts?.filter((x) => x.recipient === a.id),
        review: {
          author: pkg.review.author,
          sources: [],
          clauses: pkg.review.clauses
            .filter((x) => x.approved)
            .map(({ name, text, approved, revision }) => ({
              name,
              text,
              approved,
              revision,
              source: '已确认',
            })),
          checks: pkg.review.checks,
          mandatory: pkg.review.mandatory,
          history: pkg.review.history,
        },
      }
    }
    const preview = currentPreview(data, pkg.edition)
    return {
      ...pkg,
      intake: origin ? { id: origin.id, seq: origin.seq } : undefined,
      review: {
        ...pkg.review,
        batchSeq: batch?.seq,
        initial: a.id === pkg.owner && !batch?.revoked ? pkg.review.initial : undefined,
      },
      example:
        pkg.review.sample || (a.id === pkg.owner && !pkg.edition.parentRelease && !pkg.published)
          ? example
          : undefined,
      previewId: preview?.previewId,
      previewExpiresAt: preview?.expiresAt,
    }
  }
  if (group === 'projects') return id ? taskView(data, id, a) : projectList(data, a)
  if (group === 'operations') return inbox(data, a)
  if (group === 'directory') {
    const products = visibleProducts(data, a)
    const allowed = new Set(products.flatMap((p) => p.capabilityIds))
    for (const e of data.editions)
      if (canReadEdition(data, a, e)) for (const c of e.capabilities) allowed.add(c.definitionRef)
    return {
      titles: topics.map((name, i) => ({ id: 'standard-' + i, name })),
      definitions: data.definitions.filter((d) => allowed.has(d.id)),
      summaries: data.summaries.filter((s) => products.some((p) => p.id === s.id)),
      assets: readableAssets(data, a).map(({ id, name, category, revision, shared, listedIn, owner }) => ({
        editable: owner === a.id,
        productIds: products
          .filter(
            (p) =>
              listedIn?.includes(p.id) ||
              (p.ownerRef === a.id && data.productAssets.some((x) => x.product === p.id && x.asset === id)) ||
              data.editions.some(
                (e) =>
                  e.productId === p.id &&
                  canReadEdition(data, a, e) &&
                  e.pins.some((pin) => pin.assetId === id),
              ),
          )
          .map((p) => p.id),
        id,
        name,
        category,
        revision,
        shared,
        listedIn: listedIn?.filter((productId) => products.some((p) => p.id === productId)),
      })),
    }
  }
}

export function createHandler(): Connect.NextHandleFunction {
  const passwords = localPasswords()
  const labs = new Map<string, Workspace>()
  return async (req, res, next) => {
    const path = req.url?.split('?')[0] ?? ''
    const mcp = path.startsWith('/mcp/')
    const local = mcp || path.startsWith('/api/sample/')
    if (!local && !path.startsWith('/api/v1/')) return next()
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    const [group = '', id] = path.slice(local ? 12 : 8).split('/')
    const jar = 'sm_sample_' + req.headers.host?.split(':').at(-1)
    let sid = req.headers.cookie
      ?.split('; ')
      .find((c) => c.startsWith(jar + '='))
      ?.slice(jar.length + 1)
    let db = sid ? labs.get(sid) : undefined
    const operation =
      group === 'actions' ? Object.entries(auxiliary).find(([, path]) => path === id)?.[0] : undefined
    let binding: Binding | undefined
    try {
      if (!local) {
        binding = match(req.method ?? '', path.slice(8))
        if (!binding) {
          reject(res, undefined, 'NOT_FOUND')
          return
        }
      }
      if (!db && binding?.op === 'session') {
        sid = crypto.randomUUID()
        db = workspace(passwords)
        labs.set(sid, db)
        if (labs.size > 100) labs.delete(labs.keys().next().value!)
        res.setHeader('Set-Cookie', jar + '=' + sid + '; Path=/; HttpOnly; SameSite=Strict')
      }
      check(db, '请重新登录', 'SESSION_REQUIRED')
      let input: unknown
      if (req.method !== 'GET') {
        check(req.method === 'POST')
        const chunks: Buffer[] = []
        let length = 0
        for await (const chunk of req) {
          length += chunk.length
          check(length <= 8 * 1024 * 1024, '请分批提交')
          chunks.push(chunk)
        }
        if (length) {
          const mime = req.headers['content-type']?.split(';')[0]
          if (binding?.route.input === 'Binary') {
            check(mime === 'application/octet-stream')
            input = Buffer.concat(chunks)
          } else {
            check(mime === 'application/json')
            input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          }
        }
      }
      const s = session(db)
      if (binding) {
        const call = parse(req, binding, input, s.csrfToken)
        if (call.op === 'stream') {
          check(s.actor?.writer, '请重新登录', 'SESSION_REQUIRED')
          stream(db, call, res, s.actor, req.headers['last-event-id']?.toString())
          return
        }
        const result = handle(db, call)
        respond(res, binding, result)
        return
      }
      // Transitional presentation and local-only actions live outside the versioned API.
      if (req.method === 'GET' && group === 'context') {
        res.end(JSON.stringify({ actor: s.actor, presetEnabled: s.presetEnabled }))
        return
      }
      if (mcp) {
        check(req.method === 'POST' && s.actor, '请重新登录', 'SESSION_REQUIRED')
        const result = rpc(db, s.actor, path.slice(5), req.headers.authorization, input)
        if (!result) {
          res.writeHead(202).end()
          return
        }
        res.end(JSON.stringify(result))
        return
      }
      if (req.method === 'POST')
        check(s.csrfToken === req.headers['x-csrf-token'], '会话已变更，请重新确认', 'CSRF_INVALID')
      if (group === 'reset' && req.method === 'POST') {
        Object.assign(db, workspace(passwords))
        res.end('{}')
        return
      }
      const actor = s.actor
      check(actor, '请重新登录', 'SESSION_REQUIRED')
      if (req.method === 'GET') {
        res.end(JSON.stringify(need(read(db, actor, group, id))))
        return
      }
      check(
        input &&
          typeof input === 'object' &&
          !Array.isArray(input) &&
          Object.values(input).every((v) => typeof v === 'string'),
      )
      const f = input as Fields
      if (group === 'project-delivery') {
        res.end(JSON.stringify(projectDelivery(db, actor, need(id), f)))
        return
      }
      if (group === 'simulation') {
        simulate(db, actor, f)
        res.end('{}')
        return
      }
      if (group === 'host') {
        res.end(JSON.stringify(host(db, actor, need(f.grantId))))
        return
      }
      if (group === 'references') {
        const fileId = f.kind === 'excerpt' ? await verifyExcerpt(db, actor, f) : undefined
        check(
          session(db).actor?.id === actor.id && session(db).csrfToken === s.csrfToken,
          '会话已变化',
          'SESSION_REQUIRED',
        )
        const file = fileId
          ? need(db.files.find((x) => x.id === fileId && x.actor === actor.id && !x.revoked))
          : undefined
        const result = registerReference(db, actor, f)
        if (file) file.verified = [...new Set([...(file.verified ?? []), result.ref])]
        res.end(JSON.stringify(result))
        return
      }
      check(group === 'actions' && id, '操作不存在', 'NOT_FOUND')
      if (id === 'lookup') {
        const old = db.results.find(
          (x) => x.actor === actor.id && x.key === f.key && x.op === f.op && x.target === f.target,
        )
        check(settingsOps.includes(f.op ?? '') ? actor.admin : actor.writer, '没有访问权限', 'ACCESS_DENIED')
        if (old)
          check(
            replayAllowed(db, actor, old.op, old.target, old.sources),
            '产品已移交或来源权限已变化',
            'ACCESS_DENIED',
          )
        res.end(JSON.stringify(old?.outcome ?? { state: 'unknown' }))
        return
      }
      check(operation, '操作不存在', 'NOT_FOUND')
      const version = req.headers['if-match']
      check(
        typeof version === 'string' && /^"[1-9][0-9]*"$/.test(version),
        '缺少版本条件',
        'IF_MATCH_REQUIRED',
      )
      res.end(
        JSON.stringify(
          execute(
            db,
            actor,
            operation,
            f,
            String(req.headers['idempotency-key'] ?? ''),
            Number(version.slice(1, -1)),
          ),
        ),
      )
    } catch (e) {
      const reason = problemCode(e, binding, local ? operation : undefined)
      const code = reason ?? (e instanceof Error && 'code' in e ? String(e.code) : 'INVALID_INPUT')
      if (db && req.method === 'POST') audit(db, binding?.op ?? operation ?? '本机操作', '', code)
      if (!local || reason) {
        reject(res, binding, reason ?? 'NOT_FOUND')
        return
      }
      res.statusCode =
        (
          {
            ACCESS_DENIED: 403,
            SESSION_REQUIRED: 401,
            CSRF_INVALID: 403,
            NOT_FOUND: 404,
            VERSION_CHANGED: 412,
            IF_MATCH_REQUIRED: 428,
            KEY_CONFLICT: 409,
          } as Record<string, number>
        )[code] ?? 400
      res.end(JSON.stringify({ code, message: e instanceof Error && 'code' in e ? e.message : '输入无效' }))
    }
  }
}
export function sampleService(): Plugin {
  return {
    name: 'workspace-samples',
    configureServer(s) {
      s.middlewares.use(createHandler())
    },
    configurePreviewServer(s) {
      s.middlewares.use(createHandler())
    },
  }
}
