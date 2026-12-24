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
      const score = terms.reduce((n, t) => n + (title.includes(t) ? 3 : body.includes(t) ? 1 : 0), 0)
      return {
        item: x,
        score: score ? score + (x.name.includes('测试用例') ? 0.4 : 0) + (q.includes(title) ? 5 : 0) : 0,
      }
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
  return ranked.map((x) => x.item)
}
