import { readEntries } from '../src/studio/entries.ts'
import { randomUUID as uid } from 'node:crypto'
import { visibleProducts } from './productInfo.ts'
import { categories, type Kind } from '../src/product/model.ts'
import type { Assistant, Original } from '../src/studio/model.ts'
import type { Fields, Person } from '../src/work/types.ts'
import { asset } from './catalog.ts'
import { check, need, type Workspace } from './work.ts'

function checkRows(category: Kind, body: string) {
  const { invalid, rows } = readEntries(category, body)
  check(
    !invalid && rows.every((row) => row.cells.slice(0, 2).every((x) => x.trim())),
    '请核对表格结构、编号和必填字段',
  )
}
export function editAsset(db: Workspace, a: Person, op: string, f: Fields) {
  if (op === 'registerAsset') {
    check(f.name && f.body?.trim() && categories.includes(f.category as Kind), '请选择类别并填写原件')
    check(!db.assets.some((x) => x.name === f.name && x.category === f.category), '已有同名登记，请核对原件')
    checkRows(f.category as Kind, need(f.body))
    const created = asset(uid(), f.name, f.category as Kind, need(f.body))
    if (f.dependency) {
      const target = need(db.assets.find((x) => x.id === f.dependency))
      need(created.revisions[0]).dependencies = [
        {
          assetId: target.id,
          revision: target.revision,
          kind: f.kind === '说明引用' || f.kind === '验证必需' ? f.kind : '运行必需',
        },
      ]
    }
    db.assets.unshift({ ...created, owner: a.id })
    return '已登记并封存首版'
  }
  const item = need(db.assets.find((x) => x.id === f.id && x.owner === a.id))
  const original = need(item.revisions.find((r) => r.revision === f.revision))
  check(!original.blocked, '原修订已停止供给')
  switch (op) {
    case 'stageFile': {
      check(
        f.revision === item.revision &&
          f.path &&
          f.path.length <= 180 &&
          f.path.split('/').every((s) => s !== '.' && s !== '..' && /^[A-Za-z0-9._一-龥-]+$/.test(s)) &&
          f.body,
        '请使用有效相对路径和非空文件',
      )
      item.restore = item.draft ?? original.body
      item.restoreFiles = item.draftFiles ?? original.files ?? []
      item.draft = item.restore
      item.draftFiles = item.restoreFiles.filter((x) => x.path !== f.path)
      const previous = original.files?.find((x) => x.path === f.path && x.body === f.body)
      item.draftFiles.push(previous ?? { path: f.path, body: f.body, fileId: uid() })
      return '已保存至文件工作稿'
    }
    case 'editAssetDraft':
      item.restoreFiles = item.draftFiles ?? original.files ?? []
      check(f.body?.trim() && f.revision === item.revision, '旧版不能直接覆盖当前稿')
      item.restore = item.draft ?? original.body
      item.draft = f.body
      return '工作稿已保存，原件仍为原修订'
    case 'restore':
      item.draft = need(item.restore)
      item.draftFiles = item.restoreFiles
      delete item.restoreFiles
      delete item.restore
      return '已恢复至上次保存前'
    case 'newAssetDraft':
      item.restore = item.draft ?? need(item.revisions.at(-1)).body
      item.restoreFiles = item.draftFiles ?? item.revisions.at(-1)?.files ?? []
      item.draftFiles = original.files ?? []
      item.draft = original.body
      return '已从历史修订起草'
    case 'revise':
      check(item.draft && item.draft === f.body && item.revision === f.revision, '请先保存当前输入并核对修订')
      check(
        item.draft !== original.body ||
          JSON.stringify(item.draftFiles ?? []) !== JSON.stringify(original.files ?? []),
        '内容未变化',
      )
      checkRows(item.category, item.draft)
      revise(item, item.draft)
      need(item.revisions.at(-1)).files = item.draftFiles ?? original.files
      delete item.draftFiles
      delete item.restoreFiles
      delete item.draft
      item.draftFiles = item.restoreFiles
      delete item.restoreFiles
      delete item.restore
      return '新修订已封存，已发布清单保持原版'
    case 'addLocation':
      check(
        f.body === original.body && f.ref && item.revision === original.revision,
        '同版正文不符或位置不可用',
        'LOCATION_UNKNOWN',
      )
      original.external = f.ref
      original.offline = false
      return '已核实第二位置'
    case 'lookupExternal':
      check(original.external)
      original.offline = !original.offline
      return original.offline ? '外部位置失联，停用该位置' : '重新核实可读'
    case 'listPublic':
      item.shared = !item.shared
      return '已更新公共登记，版本清单未变'
    default:
      check(false)
  }
}
export function revise(item: Original, body: string) {
  item.revision = '1.' + item.revisions.length
  item.revisions.push({
    revision: item.revision,
    body,
    dependencies: structuredClone(item.revisions.findLast((r) => !r.blocked)?.dependencies),
  })
}
export function assistant(): Assistant {
  return { denied: '', primary: '本机主模型', backup: '本机备用模型', override: '', chats: [] }
}
export function chat(db: Workspace, a: Person, op: string, f: Fields) {
  const ai = db.ai
  if (op === 'saveAgent') {
    check(
      a.admin &&
        (f.primary || f.disable === 'on') &&
        (!f.backup || (f.primary !== f.backup && f.override !== f.backup)),
      '需要管理员且主备不能相同',
    )
    ai.primary = f.disable === 'on' ? '' : need(f.primary)
    ai.denied = f.denied ?? ''
    ai.backup = f.backup ?? ''
    ai.override = f.override ?? ''
    return '已更新配置，新任务按当前设置执行'
  }
  if (op === 'ask') {
    check(f.question && f.permission === 'on', '未允许使用模型，请改用人工核对', 'MODEL_DENIED')
    check(
      (ai.override || ai.primary) && (ai.override || ai.primary) !== ai.denied,
      '指定模型未配置或已失权，不能回退',
      'MODEL_DENIED',
    )
    const model = f.fail === 'on' ? ai.backup : ai.override || ai.primary
    check(model && ai.denied !== model, '主模型不可用且未配置备用', 'MODEL_UNAVAILABLE')
    ai.chats.unshift({
      id: uid(),
      model,
      state: '已受理',
      attempt: 1,
      question: f.question,
      answer: '',
      owner: a.id,
      citations: [],
      turns: [],
      cursor: 0,
    })
    return '已受理，可离开后续查'
  }
  const j = need(ai.chats.find((x) => x.id === f.id && x.owner === a.id))
  check(f.attempt === String(j.attempt), '旧尝试已失效')
  if (!['stop', 'cancelFailed'].includes(op))
    check(j.model !== ai.denied, '模型权限已收回，停止旧结果', 'MODEL_DENIED')
  if (op === 'followUp') {
    check((ai.override || ai.primary) && (ai.override || ai.primary) !== ai.denied, '主模型不可用')
    check(j.state === '已完成' && f.question && f.permission === 'on', '请确认本次授权')
    j.turns.push({ question: j.question, answer: j.answer, model: j.model, citations: j.citations })
    if (j.turns.length > 3)
      j.compressed = j.turns
        .slice(0, -3)
        .map((x) => x.question.slice(0, 32))
        .join(' / ')
    j.model = ai.override || ai.primary
    j.question = f.question
    j.answer = ''
    j.citations = []
    j.cursor = 0
    j.attempt++
    j.state = '已受理'
  } else if (op === 'partial') {
    check(j.state === '运行中' && f.cursor === String(j.cursor), '事件序号过期，请重新读取')
    j.cursor++
    j.answer = '正在核对产品定义与固定引用…'
  } else if (op === 'cancelFailed') {
    check(j.state === '停止待确认', '请先停止任务')
    return '子任务取消失败，保留停止状态，请补确认'
  } else if (op === 'stop') {
    check(['已受理', '运行中', '等待补写', '停止待确认'].includes(j.state))
    j.state = j.state === '停止待确认' ? '已停止' : '停止待确认'
    j.answer = ''
    j.cursor = 0
    j.citations = []
  } else if (op === 'rerun') {
    check(j.state === '已完成', '停止后不能重启原请求')
    j.state = '已受理'
    j.attempt++
    j.answer = ''
    j.cursor = 0
    j.citations = []
    delete j.tokens
  } else if (op === 'run') {
    if (j.state === '已受理') j.state = '运行中'
    else if (j.state === '运行中') j.state = '等待补写'
    else if (j.state === '等待补写') {
      const permitted = visibleProducts(db, a).filter((p) => !j.productId || p.id === j.productId)
      const capabilities = new Set(permitted.flatMap((p) => p.capabilityIds))
      const hit = db.definitions
        .filter((d) => capabilities.has(d.id))
        .filter((d) => j.question.includes(d.name) || j.question.includes(d.domain.slice(0, 2)))
      j.answer = hit.length
        ? hit.map((d) => d.name + ' · ' + d.statement).join('\n')
        : '当前产品定义没有匹配依据，请核对原件或转交责任人。'
      const latest = permitted.flatMap((p) =>
        p.releases.filter((x) => x.state === 'current').map((r) => r.id),
      )
      const active = db.releases.filter((r) => latest.includes(r.releaseId))
      j.citations = db.editions
        .filter((e) => active.some((r) => r.draftId === e.id))
        .flatMap((e) =>
          e.pins
            .filter((pin) =>
              pin.uses.some((u) => u.purpose === 'test' && hit.some((d) => d.id === u.capabilityId)),
            )
            .map((pin) => ({
              name: need(db.assets.find((x) => x.id === pin.assetId)).name,
              assetId: pin.assetId,
              revision: pin.revision,
            })),
        )
      j.cursor++
      j.state = '已完成'
    } else check(false, '停止或结束后拒绝迟到结果')
  } else check(false)
  return j.state
}
