import { localPasswords } from '../mock/localAccounts'
import { expect, test, type APIRequestContext } from '@playwright/test'
const base = '/api/v1/'
async function login(request: APIRequestContext, loginName: import('../src/work/types').Role = 'product') {
  const session = await (await request.get(base + 'session')).json()
  expect(Object.keys(session).sort()).toEqual(['csrfToken', 'presetEnabled', 'state'])
  const context = await (await request.get('/api/sample/context')).json()
  expect(context).not.toHaveProperty('samples')
  const password = localPasswords()[loginName]
  const kind = 'personal'
  const doLogin = (data: object) =>
    request.post(base + 'session/login', { data, headers: { 'X-CSRF-TOKEN': session.csrfToken } })
  expect((await doLogin({ loginName, password })).status()).toBe(400)
  const res = await doLogin({ loginName, password, method: kind })
  expect(res.status()).toBe(200)
  const signed = await res.json()
  expect(Object.keys(signed).sort()).toEqual(['csrfToken', 'personId', 'state'])
  expect(signed.personId).toBe(loginName)
  expect(signed.csrfToken).not.toBe(session.csrfToken)
  return { 'X-CSRF-TOKEN': signed.csrfToken }
}
test('个人原话按契约提交，拒绝旧入口和错误报文，查回执不重复写', async ({ request }) => {
  const auth = await login(request)
  const headers = { ...auth, 'Idempotency-Key': 'note-1' }
  const create = (data: object) => request.post(base + 'intakes', { headers, data })
  expect(
    (await request.post(base + 'commands/startIntake', { headers, data: { statement: '不可用' } })).status(),
  ).toBe(404)
  expect((await create({ statement: 'missing kind' })).status()).toBe(400)
  const data = { kind: 'note', statement: '设备报修转单要保留现场原因' }
  expect((await create({ ...data, productId: 'extra' })).status()).toBe(400)
  expect((await request.post(base + 'intakes', { headers: auth, data })).status()).toBe(400)
  const saved = await create(data)
  expect(saved.status()).toBe(200)
  const n = await saved.json()
  expect(n.state).toBe('private')
  expect(saved.headers().etag).toBe('"1"')
  expect(await (await create(data)).json()).toEqual(n)
  const clash = await create({ ...data, statement: '内容不同' })
  expect(clash.status()).toBe(409)
  expect(await clash.json()).toMatchObject({
    code: 'KEY_CONFLICT',
    action: 'reconcile',
    traceId: expect.any(String),
  })
  const query = { operationId: 'startIntake', key: 'note-1', scope: 'collection.startIntake' }
  const lookup = await request.post(base + 'commands/lookup', { headers: auth, data: query })
  expect(await lookup.json()).toMatchObject({ operationId: 'startIntake', state: 'committed', result: n })
  const path = base + 'intakes/' + n.id
  const ref = await (
    await request.post('/api/sample/references', {
      headers: auth,
      data: { kind: 'content', subject: n.id, text: '变更后的报修要求' },
    })
  ).json()
  const payload = { contentRef: ref.ref }
  const edit = (key: string, seq?: string) =>
    request.post(path, {
      headers: { ...auth, 'Idempotency-Key': key, ...(seq ? { 'If-Match': seq } : {}) },
      data: payload,
    })
  expect((await edit('edit')).status()).toBe(428)
  const ok = await edit('edit', '"1"')
  expect(ok.status()).toBe(200)
  expect(ok.headers().etag).toBe('"2"')
  expect((await edit('edit-2', '"1"')).status()).toBe(412)
  expect(await (await edit('edit', '"1"')).json()).toEqual(await ok.json())
  expect(await (await request.get(path)).json()).toMatchObject({ seq: 2, contentRef: ref.ref })
  expect((await request.post(base + 'session/logout', { headers: auth })).status()).toBe(200)
  const other = await login(request, 'project')
  expect((await request.get(path)).status()).toBe(403)
  expect(
    await (await request.post(base + 'commands/lookup', { headers: other, data: query })).json(),
  ).toMatchObject({ state: 'unknown' })
})
test('版本稿按产品作用域创建和回读，缺证预览不得发布', async ({ request }) => {
  const auth = await login(request)
  const product = await request.get(base + 'products/p-2')
  const headers = { ...auth, 'Idempotency-Key': 'new-edition', 'If-Match': product.headers().etag! }
  const invalid = await request.post(base + 'products/p-2/editions', {
    headers: { ...headers, 'Idempotency-Key': 'invalid-version' },
    data: { kind: 'initial', version: 'Test-11' },
  })
  expect(invalid.status()).toBe(400)
  const edition = await request.post(base + 'products/p-2/editions', {
    headers,
    data: { kind: 'initial', version: 'V11.0' },
  })
  expect(edition.status()).toBe(200)
  const e = await edition.json()
  const draft = base + 'editions/' + e.id
  expect(await (await request.get(draft)).json()).toEqual(e)
  const preview = await request.post(draft + '/previews', {
    headers: { ...headers, 'Idempotency-Key': 'pre', 'If-Match': edition.headers().etag! },
    data: { manifestRef: e.manifestRef },
  })
  expect(preview.status()).toBe(200)
  const result = await preview.json()
  expect(result.eligible).toBe(false)
  expect(result.blockers.length).toBeGreaterThan(0)
  expect(await (await request.get(base + 'previews/' + result.previewId)).json()).toEqual(result)
  const blocked = await request.post(draft + '/publication', {
    headers: { ...headers, 'Idempotency-Key': 'pub', 'If-Match': edition.headers().etag! },
    data: { manifestRef: e.manifestRef, previewId: result.previewId, approvalRef: 'missing' },
  })
  expect(blocked.status()).toBe(422)
  expect((await (await request.get(base + 'products/p-2')).json()).releases).toHaveLength(0)
})
test('记忆删除和连接撤销后不能由原命令重建或读取', async ({ request }) => {
  const headers = await login(request)
  const p = (await (await request.get('/api/sample/projects/west')).json()).project
  const instanceId = p.instanceId
  const ref = async (kind: string, text: string) =>
    (
      await (
        await request.post('/api/sample/references', { headers, data: { kind, text, subject: instanceId } })
      ).json()
    ).ref
  const grant = await request.post(base + 'connections/grants', {
    headers,
    data: { instanceId, method: 'limited_token', approvalRef: await ref('permission', 'read') },
  })
  expect(grant.ok()).toBeTruthy()
  const { grantId } = await grant.json()
  const data = {
    kind: 'project',
    instanceId,
    content: '只能本人使用',
    instructionRef: await ref('remember', '本人保存'),
  }
  const write = (key: string) =>
    request.post(base + 'memories', { data, headers: { ...headers, 'Idempotency-Key': key } })
  const query = (key: string) =>
    request.post(base + 'commands/lookup', {
      headers,
      data: { operationId: 'remember', scope: 'collection.remember', key },
    })
  const saved = await write('first')
  expect(saved.ok()).toBeTruthy()
  const memory = base + 'memories/' + (await saved.json()).id
  expect((await request.get(memory)).ok()).toBeTruthy()
  expect(
    (
      await request.post(memory + '/delete', {
        headers: { ...headers, 'Idempotency-Key': 'remove', 'If-Match': saved.headers().etag! },
        data: { confirmed: true },
      })
    ).ok(),
  ).toBeTruthy()
  expect((await write('first')).status()).toBe(403)
  expect((await query('first')).status()).toBe(403)
  expect((await (await request.get(base + 'memories')).json()).items).toHaveLength(0)
  expect((await write('second')).ok()).toBeTruthy()
  expect(
    (
      await request.post(base + 'connections/grants/' + grantId + '/revoke', {
        headers,
        data: { confirmed: true },
      })
    ).ok(),
  ).toBeTruthy()
  expect((await query('second')).status()).toBe(403)
  expect((await write('second')).status()).toBe(403)
})
test('拒绝与上传文件不一致的摘录', async ({ request }) => {
  const headers = await login(request)
  const token = await request.post(base + 'files', {
    headers: { ...headers, 'Idempotency-Key': 'file', 'Content-Type': 'application/octet-stream' },
    data: Buffer.from('人数:2'),
  })
  const { fileRef } = await token.json()
  const text = (n: number) =>
    JSON.stringify({ fileRef, name: '人数.txt', rows: [{ position: '第 1 行', text: '人数:' + n }] })
  const verify = (n: number) =>
    request.post('/api/sample/references', {
      headers,
      data: { kind: 'excerpt', subject: 'draft', text: text(n) },
    })
  expect((await verify(4)).status()).toBe(400)
  expect((await verify(2)).ok()).toBeTruthy()
})
test('工具只读目录、本人上下文及回传独立授权，跨实例和撤权后拒绝读取', async ({ request }) => {
  let headers = await login(request)
  const read = async (path: string) => {
    const res = await request.get(base + path)
    expect(res.status(), path).toBe(200)
    return res.json()
  }
  const p = (await (await request.get('/api/sample/projects/west')).json()).project
  const inst = 'instances/' + p.instanceId
  const ref = async (kind: string, text: string, subject: string) =>
    (await (await request.post('/api/sample/references', { headers, data: { kind, subject, text } })).json())
      .ref
  const grant = await request.post(base + 'connections/grants', {
    headers,
    data: {
      instanceId: p.instanceId,
      method: 'limited_token',
      approvalRef: await ref('permission', 'read,model,write', p.instanceId),
    },
  })
  const { grantId } = await grant.json()
  const h = await (await request.post('/api/sample/host', { headers, data: { grantId } })).json()
  const path = '/mcp/' + h.endpointKey
  const send = (method: string, params: object = {}, token = h.access) =>
    request.post(path, {
      headers: { Authorization: 'Bearer ' + token },
      data: { jsonrpc: '2.0', id: 'request', method, params },
    })
  const call = async (name: string, args: object) => {
    const res = await send('tools/call', { name, arguments: args })
    expect(res.status(), name).toBe(200)
    const body = await res.json()
    expect(body.error).toBeUndefined()
    return body.result.structuredContent
  }
  expect((await send('tools/list', {}, 'invalid')).status()).toBe(403)
  expect((await (await send('initialize')).json()).result.capabilities.tools).toEqual({})
  const tools = (await (await send('tools/list')).json()).result.tools
  expect(tools.map((x: { name: string }) => x.name).sort()).toEqual([
    'list_project_assets',
    'project_context',
    'read_project_item',
    'related_project_items',
    'search_project',
  ])
  expect((await read('connections/grants')).items).toHaveLength(1)
  expect((await read('connections/grants/' + grantId)).state).toBe('active')
  expect((await read(inst + '/return-setting')).returnAllowed).toBe(true)
  expect((await read(inst + '/links')).items[0].id).toBe(p.linkId)
  const resolution = await request.post(base + inst + '/resolve', {
    headers,
    data: { taskRef: h.task, engineeringRef: h.engineeringRef, module: h.module },
  })
  expect((await resolution.json()).items[0].id).toBe(h.linkId)
  const project = 'projects/' + p.id
  expect((await read(project + '/links/' + p.linkId + '/loads/' + p.loadId)).state).toBe('verified')
  const ctx = await call('project_context', { hostTaskProof: h.hostTaskProof })
  expect(ctx.scopes[0].baselineRev).toBe('V1.0')
  expect(
    (
      await send('tools/call', { name: 'list_project_assets', arguments: { contextRef: 'other-instance' } })
    ).status(),
  ).toBe(403)
  const contextRef = ctx.contextRef
  const items = (await call('list_project_assets', { contextRef })).items
  const item = items.find((x: { id: string }) => x.id === 'order-retry-test')
  expect(item.revision).toBe('1.0')
  const id = item.id
  expect((await call('search_project', { contextRef, question: '查单为空' })).items[0].id).toBe(id)
  expect((await call('read_project_item', { contextRef, id })).excerpt).toContain('禁止直接重提')
  expect((await call('related_project_items', { contextRef, id })).items.length).toBeGreaterThan(0)
  const data = {
    task: h.task,
    engineeringRef: h.engineeringRef,
    module: h.module,
    eventId: 'case-b',
    sourceRev: item.revision,
    returnGrantRef: grantId,
    segmentRef: id,
    purpose: 'delivery',
    content: '复核原流水',
    confirmed: true,
    returnAllowed: true,
    modelAllowed: true,
    shareAllowed: false,
    kind: 'package',
    linkId: h.linkId,
    pid: 'p-1',
    productVersion: 'V1.0',
    assetKey: id,
    loadedRevision: item.revision,
    loadRef: h.loadRef,
  }
  const confirmationRef = await ref('confirmation', JSON.stringify(data), grantId)
  const args = { ...data, confirmationRef }
  const receipt = await call('submit_confirmed_result', args)
  expect(await call('submit_confirmed_result', args)).toEqual(receipt)
  expect(
    (
      await send('tools/call', {
        name: 'submit_confirmed_result',
        arguments: { ...args, content: '另一份原文' },
      })
    ).status(),
  ).not.toBe(200)
  expect(await call('get_result_receipt', { eventId: data.eventId })).toEqual(receipt)
  expect(
    (await read(project + '/receipts')).items.some((x: { id: string }) => x.id === receipt.receiptId),
  ).toBeTruthy()
  expect(await read(project + '/receipts/' + data.eventId)).toEqual(receipt)
  for (const [change, status] of [
    [{ eventId: 'wrong-version', productVersion: 'V2.0' }, 'mismatch'],
    [{ eventId: 'pending-load', loadRef: 'missing-load' }, 'load_pending'],
    [{ eventId: 'unbound-link', linkId: 'missing-link' }, 'unbound'],
    [{ eventId: 'other-key-same-result' }, 'received'],
  ] as const) {
    const next = { ...data, ...change }
    const refId = await ref('confirmation', JSON.stringify(next), grantId)
    const parked = await call('submit_confirmed_result', { ...next, confirmationRef: refId })
    expect(parked.status).toBe(status)
    expect(await read(project + '/receipts/' + change.eventId)).toEqual(parked)
    const view = await (await request.get('/api/sample/projects/west')).json()
    const info = view.receipts.find((row: { event: string }) => row.event === change.eventId)
    if (status === 'received') expect(info.duplicateOf).toBe(receipt.receiptId)
    else expect(info.body).toBe('')
    expect(info.share).toBe(false)
  }
  const segmentRef = await ref(
    'segment',
    JSON.stringify({
      target: id,
      kind: 'test',
      audience: 'product',
      condition: '',
      previous: 'unknown-prior',
    }),
    grantId,
  )
  const sequenced = { ...data, eventId: 'before-prior', segmentRef }
  const waiting = await call('submit_confirmed_result', {
    ...sequenced,
    confirmationRef: await ref('confirmation', JSON.stringify(sequenced), grantId),
  })
  expect(waiting.status).toBe('order_pending')
  expect(await read(project + '/receipts/before-prior')).toEqual(waiting)
  const revoke = await call('revoke_result', {
    eventId: data.eventId,
    confirm: true,
    confirmationRef: await ref('withdraw', '确认撤回本份来源', receipt.receiptId),
  })
  expect(revoke.status).toBe('withdrawn')
  expect(await call('submit_confirmed_result', args)).toEqual(revoke)
  expect((await request.post(base + 'session/logout', { headers })).ok()).toBeTruthy()
  headers = await login(request, 'admin')
  const config = await read('agents/workbench')
  const instructionsRef = await ref(
    'instructions',
    JSON.stringify({ denied: '本机主模型', disable: false }),
    'workbench',
  )
  const toolPolicyRef = await ref('tools', 'product-read', 'workbench')
  const update = await request.post(base + 'agents/workbench', {
    headers: { ...headers, 'If-Match': '"' + config.seq + '"', 'Idempotency-Key': 'deny-current' },
    data: { selection: 'inherit', profileRev: '1', instructionsRef, toolPolicyRef },
  })
  expect((await update.json()).effective.state).toBe('denied')
  expect((await request.post(base + 'session/logout', { headers })).ok()).toBeTruthy()
  headers = await login(request)

  expect((await (await send('tools/list')).json()).result.tools).toHaveLength(0)
  expect(
    (await send('tools/call', { name: 'read_project_item', arguments: { contextRef, id } })).status(),
  ).toBe(403)
  expect(await call('get_result_receipt', { eventId: data.eventId })).toEqual(revoke)
  expect(
    (
      await request.post(base + 'connections/grants/' + grantId + '/revoke', {
        headers,
        data: { confirmed: true },
      })
    ).ok(),
  ).toBeTruthy()
  expect(
    (await send('tools/call', { name: 'read_project_item', arguments: { contextRef, id } })).status(),
  ).toBe(403)
})
test('账号限制、策略、本人审计、能力续写和交接按当前授权回读', async ({ request }) => {
  let headers = await login(request, 'admin')
  const get = async (path: string) => {
    const row = await request.get(base + path)
    expect(row.status(), path).toBe(200)
    return row.json()
  }
  const post = async (path: string, data: object, key: string, seq?: number) => {
    const res = await request.post(base + path, {
      headers: { ...headers, 'Idempotency-Key': key, ...(seq ? { 'If-Match': '"' + seq + '"' } : {}) },
      data,
    })
    expect(res.status(), path + ' ' + (await res.text())).toBe(200)
    return res.json()
  }
  const basis = async (subject: string) =>
    (
      await (
        await request.post('/api/sample/references', {
          headers,
          data: { kind: 'basis', subject, text: '当班交接记录' },
        })
      ).json()
    ).ref
  const policy = await get('login-policy')
  expect(policy.presetEnabled).toBe(false)
  const decisionRef = await basis('policy')
  const unchanged = await request.post(base + 'login-policy', {
    headers: { ...headers, 'Idempotency-Key': 'unchanged-preset', 'If-Match': '"' + policy.seq + '"' },
    data: { presetEnabled: false, decisionRef },
  })
  expect(unchanged.status()).toBe(409)
  expect(await unchanged.json()).toMatchObject({ code: 'POLICY_UNCHANGED', action: 'refresh' })
  expect((await get('login-policy')).seq).toBe(policy.seq)
  const opened = await post('login-policy', { presetEnabled: true, decisionRef }, 'enable-preset', policy.seq)
  expect(opened.presetEnabled).toBe(true)
  expect(
    (
      await post(
        'login-policy',
        { presetEnabled: false, decisionRef: await basis('policy') },
        'disable-preset',
        opened.seq,
      )
    ).presetEnabled,
  ).toBe(false)
  const user = await get('people/member')
  const declined = await request.post(base + 'restrictions', {
    headers: { ...headers, 'Idempotency-Key': 'declined' },
    data: { basisId: user.id, reasonRef: await basis(user.id), confirmed: false },
  })
  expect(declined.status()).toBe(422)
  expect(await declined.json()).toMatchObject({ code: 'ROLE_CONFIRMATION_REQUIRED', action: 'confirm' })
  expect(
    (
      await post(
        'restrictions',
        { basisId: user.id, reasonRef: await basis(user.id), confirmed: true },
        'restricted',
      )
    ).state,
  ).toBe('restricted')
  expect((await get('audit/restricted')).label).toBe('restrict')
  expect((await request.get(base + 'products/p-2')).status()).toBe(403)
  expect((await request.post(base + 'session/logout', { headers })).ok()).toBeTruthy()
  headers = await login(request)
  const product = await get('products/p-2')
  const input = await post('products/p-2/capability-drafts', { statement: '对账申请' }, 'cap', product.seq)
  const saved = await post(
    'capability-drafts/' + input.id,
    { statement: '对账后申请退款' },
    'edit',
    input.seq,
  )
  expect(await get('capability-drafts/' + input.id)).toEqual(saved)
  expect(
    (
      await post(
        'products/p-2/handover',
        { newOwnerRef: 'project', handoverRef: await basis('p-2') },
        'hand',
        (await get('products/p-2')).seq,
      )
    ).ownerRef,
  ).toBe('project')
  const replay = await request.post(base + 'commands/lookup', {
    headers,
    data: { operationId: 'startCapability', key: 'cap', scope: 'p-2' },
  })
  expect(replay.status()).toBe(403)
})
test('检索、分页、执行依据、回流项与影响按实际引用回读', async ({ request }) => {
  const headers = await login(request)
  const get = async (path: string) => {
    const row = await request.get(base + path)
    expect(row.status(), path).toBe(200)
    return row.json()
  }
  const query = async (path: string, data: object) => {
    const res = await request.post(base + path, { headers, data })
    expect(res.status(), path).toBe(200)
    return res.json()
  }
  const list = await get('assets?limit=1')
  expect((await get('assets?limit=1&cursor=' + list.next)).items[0].id).not.toBe(list.items[0].id)
  expect(
    (await query('assets/search', { term: '订单续办', scopeRef: 'workspace' })).items.length,
  ).toBeGreaterThan(0)
  const inputs = await get('projects/west/receipts/return-01/findings')
  const finding = await get('findings/' + inputs.items[0].id)
  expect((await get('work-items/' + finding.receiptId)).items[0].id).toBe('product')
  const e = await get('releases/r1/manifest')
  const item = e.pins.find((x: { assetId: string }) => x.assetId === 'order-retry-test')
  const related = await query('impact/resolve', {
    origin: { sourceId: item.assetId, revision: item.revision, locationRef: item.assetId },
    proposedRef: e.id,
  })
  expect(related.items.length).toBeGreaterThan(0)
  const metrics = { periodId: '2026-01', scopeRef: 'workspace', metric: 'first_pass' }
  expect((await query('reports/metrics', metrics)).state).toBe('not_applicable')
  expect((await query('reports/evidence', metrics)).details).toHaveLength(0)
})
