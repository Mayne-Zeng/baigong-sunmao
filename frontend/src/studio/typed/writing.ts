import { template } from './content.ts'

export const guidance: Record<string, string> = {
  '01.01': '说明业务对象、适用范围和例外，注明依据和生效条件。',
  '03.01': '从业务目标写到验收条件，把通用流程和地方差异分开。',
  '03.02': '每行描述一条连线，例如 A[提交] -->|超时| B[查原单]。支持流程、状态及时序简图。',
  '03.05': '可写接口说明，或粘贴 OpenAPI 的 JSON、YAML 源文。预览只解析本地内容。',
  '04.01': '说明系统边界，列出上下游、模块职责和关键数据流向。',
  '04.02': '按一次调用的先后顺序，写清接口、事务边界和故障处理。',
  '04.03': '记录要解决的问题、备选方案、取舍依据和决定的影响。',
  '04.04': '注明容量假设和部署拓扑，写清降级与故障隔离条件。',
  '04.05': '分别列出共用核心、允许扩展的接口与禁止修改的部分。',
  '05.02': '写明触发条件、执行约束、停止条件以及人工交接方式。',
  '05.03': '在开头的两行 --- 之间填写 name 和 description。引用的文件需在同一个技能包中。',
  '07.02': '说明依赖、测试入口、断言和清理步骤。脚本仅作资料保存。',
  '09.07': '按使用者的任务写操作步骤、核对方法和求助渠道。',
}

export function outline(body: string) {
  let offset = 0
  let fence = ''
  const rows: { title: string; offset: number; depth: number }[] = []
  for (const line of body.split('\n')) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1]
    if (marker) {
      if (!fence) fence = marker
      else if (marker.startsWith(fence) && line.trim() === marker) fence = ''
    } else if (!fence) {
      const heading = line.match(/^(#{1,6})\s+(.+)/)
      if (heading?.[2]?.trim()) rows.push({ title: heading[2].trim(), depth: heading[1]!.length, offset })
    }
    offset += line.length + 1
  }
  return rows
}

export function outlineGaps(type: string, current: ReturnType<typeof outline>) {
  const titles = new Set(current.map((x) => x.title))
  return outline(template(type)).filter((x) => !titles.has(x.title))
}

export function inputFormat(type: string, path: string, entry: boolean) {
  if (type === '05.03' && path.split('/').at(-1) === 'SKILL.md') return '05.03'
  if (/\.(mermaid|mmd)$/i.test(path)) return '03.02'
  if (entry && type === '03.05' && /\.(json|ya?ml)$/i.test(path)) return type
  if (/\.(md|markdown)$/i.test(path))
    return entry && guidance[type] && !['03.02', '05.03'].includes(type) ? type : '01.01'
}
