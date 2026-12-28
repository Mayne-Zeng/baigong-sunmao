import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { Select } from '@/components/ui/select'
import { FormArea } from '@/components/ui/form'
import { useWork } from '@/work/Session'
import { CommandForm } from '@/work/Forms'
import type { Fields } from '@/work/types'
import { exchange, invoke } from './host'
import type { TaskView } from './model'

type Item = TaskView['items'][number]

// Check only the parent's cited revision and a role installed alongside it.
// The task cannot request extra tools or emit a command.
async function checkReferences(task: TaskView, token: string) {
  const { project, connection: c, items } = task
  const basis = items.find((item) => item.id === c.source?.sourceId && item.revision === c.source.revision)
  if (!c.read || !c.model || !basis || !c.grantId) throw Error()
  const host = await exchange({ 'X-CSRF-TOKEN': token, 'Content-Type': 'application/json' }, c.grantId)
  if (host.loadRef !== project.loadId || host.linkId !== project.linkId) throw Error()
  const ctx = await invoke(host, 'project_context', { hostTaskProof: host.hostTaskProof })
  if (
    ctx.state !== 'ready' ||
    ctx.taskRef !== project.taskRef ||
    !ctx.tools.includes('read_project_item') ||
    !ctx.tools.includes('related_project_items')
  )
    throw Error()
  const contextRef = ctx.contextRef
  const related: Item[] = []
  let cursor: string | undefined
  const seen = new Set<string>()
  do {
    const page = await invoke(host, 'related_project_items', { contextRef, id: basis.id, cursor })
    for (const hit of page.items) {
      const item = items.find((i) => i.id === hit.id && i.revision === hit.revision)
      if (!item) throw Error()
      related.push(item)
    }
    if (page.complete) break
    if (!page.next || seen.has(page.next)) throw Error()
    seen.add(page.next)
    cursor = page.next
  } while (cursor)
  const roles = related.filter((i) => i.category === 'agent')
  if (!roles.length) return []
  const read = async (item: Item) => {
    const row = await invoke(host, 'read_project_item', { contextRef, id: item.id })
    if (row.id !== item.id || row.revision !== item.revision || row.locatorRef !== project.loadId)
      throw Error()
    return row.excerpt
  }
  await read(basis)
  const results = []
  for (const role of roles) {
    const instruction = await read(role)
    const tests = [basis, ...related].filter((i) => i.category === 'test')
    results.push({ role, instruction, tests })
  }
  return results
}

export function TaskReview({ task }: { task: TaskView }) {
  const { s } = useWork()
  const { connection: c, project } = task
  const [run, start] = useState('')
  const result = useQuery({
    queryKey: [
      'workspace',
      'project-review',
      project.id,
      project.taskRef,
      project.loadId,
      c.grantId,
      c.adviceId,
      run,
    ],
    queryFn: () => checkReferences(task, s.csrfToken),
    enabled: !!run && !!c.source && c.model && c.read,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  if (!c.source || !c.model || !c.read) return null
  return (
    <section className="task-review">
      <div className="line" data-fn>
        <h3>专项核对</h3>
        <Button
          type="button"
          variant="outline"
          size="compact"
          disabled={result.isFetching}
          data-fn-tip="只查本次建议关联的角色和用例，不会回传或更改任务"
          onClick={() => start(crypto.randomUUID())}
        >
          {result.isFetching ? '正在核对' : run ? '重新核对' : '委派只读核对'}
        </Button>
      </div>
      {result.error ? (
        <Feedback tone="warning">无法核对当前原任务，请检查个人连接、模型和工具范围。</Feedback>
      ) : (
        run &&
        result.data && (
          <div>
            <small>
              本机模拟 · 父任务 {project.task} · 本次核对 {run.slice(0, 8)} · 仅读取
            </small>
            {!result.data.length && <p>本项依据没有关联已装配的角色，请由人工核实。</p>}
            {result.data.map(({ role, instruction, tests }) => (
              <div key={role.id}>
                <p>
                  核对角色　{role.name} · {role.revision}
                </p>
                <p>原任务依据　{c.citation}</p>
                <p>
                  {tests.length
                    ? '关联用例　' + tests.map((t) => t.name + ' · ' + t.revision).join('、')
                    : '未找到同一能力的测试用例，请补充验证依据。'}
                </p>
                <details>
                  <summary>查看角色要求</summary>
                  <pre>{instruction}</pre>
                </details>
              </div>
            ))}
          </div>
        )
      )}
    </section>
  )
}

export function Adaptation({
  task,
  data,
  apply,
}: {
  task: TaskView
  data: Fields
  apply: (body: string) => void
}) {
  const [kind, choose] = useState('待澄清')
  const [requirement, change] = useState('')
  const { connection: c, project } = task
  const draft = [
    project.task + ' · ' + kind + ' · ' + project.target,
    '本地要求　' + requirement.trim(),
    '固定依据　' + c.citation,
    '任务草稿　' +
      (kind === '沿用' ? '核对当前实现与固定依据一致。' : '按已确认的本地要求核实改动范围，保留原版本行为。'),
    '测试草稿　对照正常、边界和拒绝场景逐项核实，记录差异。',
    '原建议　' + c.advice,
  ].join('\n')
  if (!c.advice || c.accepted || !c.write || c.paused) return null
  return (
    <details className="task-review">
      <summary>核对本地差异与实施建议</summary>
      <p>先核对本期要求。仅带入回传草稿，实际发送前请再次核准共享范围。</p>
      <CommandForm
        op="decideAdvice"
        data={{ ...data, action: 'edit', edit: draft }}
        label="确认并带入草稿"
        disabled={kind === '待澄清'}
        onSaved={() => apply(draft)}
      >
        <Select field aria-label="本期处理建议" value={kind} onValueChange={choose}>
          {['待澄清', '沿用', '适配', '新增'].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </Select>
        <FormArea
          aria-label="本地要求与未覆盖项"
          required
          value={requirement}
          onChange={(event) => change(event.target.value)}
          placeholder="说明本地规则、未覆盖的条件或待核实问题"
        />
        {kind === '待澄清' ? <p>请先确认业务语义，再选择沿用、适配或新增。</p> : <pre>{draft}</pre>}
      </CommandForm>
    </details>
  )
}
