import type { TaskView } from '../src/projects/model.ts'

// Rank only the pinned, authorized text. No latest-version fallback.
export function lookup(items: TaskView['items'], question: string, focus?: string) {
  if (focus) return items.find((x) => x.id === focus)
  return rank(items, question)[0]
}
export function rank(items: TaskView['items'], question: string) {
  const clean = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const q = clean(question)
  const terms = [...new Set(Array.from({ length: Math.max(0, q.length - 1) }, (_, i) => q.slice(i, i + 2)))]
  const ranked = items
    .map((x) => {
      const title = clean(x.name),
        body = clean(x.body)
      const precise = /群组/.test(question) && /群组/.test(x.name) && limits(x.body).size === 1
      const score = terms.reduce((n, t) => n + (title.includes(t) ? 3 : body.includes(t) ? 1 : 0), 0)
      return {
        item: x,
        score: score
          ? score + (precise ? 10 : 0) + (x.name.includes('测试用例') ? 0.4 : 0) + (q.includes(title) ? 5 : 0)
          : 0,
      }
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
  return ranked.map((x) => x.item)
}

const numbers = '零一二三四五六七八九'
const count = (token: string) =>
  token === '两' ? 2 : /^\d+$/.test(token) ? Number(token) : numbers.indexOf(token)
const limits = (body: string) =>
  new Set(
    [...body.matchAll(/(?:一|1)主([一二两三四五六七八九]|\d+)副/g)].map((match) => 1 + count(match[1]!)),
  )

export function answerFromPin(question: string, body: string) {
  if (!/群组/.test(question) || !/(?:新增|加入|添加|增加|再加|加人|加副号|人数|满员)/.test(question))
    return body
  const caps = limits(body)
  if (caps.size !== 1 || /待核|待确认|冲突/.test(body))
    return '人数规则待核实，请指定本版有效的群组规则原件。'
  if (!/(?:新增|加入|添加|增加|再加|加人|加副号)/.test(question))
    return '本版群组上限 ' + [...caps][0] + ' 人（含主号）。'
  const current = [
    ...question.matchAll(
      /(?:当前|现有|已有|现在)(?:群组|人数|成员|共|为|有|\s)*([零一二两三四五六七八九]|\d+)\s*(?:人|名成员|个成员)/g,
    ),
  ]
  if (current.length !== 1 || /(?:不含|不计|除去)主号/.test(question)) return '请先说明当前人数和主副号构成。'
  const amount = [
    ...question.matchAll(
      /(?:新增|加入|添加|增加|再加|加)\s*(?:副号|成员)?\s*([零一二两三四五六七八九]|\d+)\s*(?:人|名|位|个|副号)/g,
    ),
  ]
  const now = count(current[0]![1]!)
  const add = amount[0] ? count(amount[0][1]!) : 0
  const limit = [...caps][0]!
  if (
    !Number.isSafeInteger(now) ||
    !Number.isSafeInteger(add) ||
    now < 1 ||
    add < 1 ||
    amount.length > 1 ||
    /(?:若干|多名|几个|十|批量|新增主号|至多|至少|或者|分别|多人|名主号|位主号|个主号)/.test(question)
  )
    return '请先核实当前人数和计划新增的副号数。'
  const choice = now + add > limit ? '拒绝新增，保留原名单。' : '按人数规则允许新增。'
  return choice + '当前 ' + now + ' 人，预计新增 ' + add + ' 人，本版上限 ' + limit + ' 人（含主号）。'
}
