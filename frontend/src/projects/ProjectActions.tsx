import { useEffect, useId, useRef, useState } from 'react'
import { Download, SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'
import { Failure } from '@/shared/api'
import { useWork } from '@/work/Session'
import type { Project } from './model'

export function ProjectActions({ project, connect }: { project: Project; connect: () => void }) {
  const { a, s } = useWork()
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [count, setCount] = useState(0)
  const controller = useRef<AbortController | null>(null)
  const notice = useId()
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    if (!count) return
    const timer = window.setTimeout(() => setCount(0), 5000)
    return () => window.clearTimeout(timer)
  }, [count])

  async function download() {
    if (controller.current) return
    const task = new AbortController()
    controller.current = task
    setCount(0)
    setError('')
    setProgress('核对套餐')
    try {
      const { downloadAssets } = await import('./downloadAssets')
      const total = await downloadAssets(project, a.id, s.csrfToken, task.signal, (n, total) => {
        setProgress(n === total ? '正在打包' : '读取资产 ' + n + '/' + total)
      })
      setCount(total)
    } catch (err) {
      if (!task.signal.aborted) {
        task.abort()
        setError(
          err instanceof Failure && err.code === 'TEMPORARY'
            ? '连接中断，请重试下载。'
            : '未能取得完整资产包，请核对项目绑定、原件和读取权限后重试。',
        )
      }
    } finally {
      controller.current = null
      setProgress('')
    }
  }

  return (
    <div className="project-actions">
      <div className="page-head-actions" data-fn>
        {project.mode === '整版' && (
          <Button
            type="button"
            variant="outline"
            loading={!!progress}
            failed={!!error}
            aria-describedby={error ? notice : undefined}
            data-fn-tip="下载可还原到项目的资产、清单和安装脚本（ZIP）"
            onClick={download}
          >
            {!progress && <Download />}
            {progress || '下载资产包'}
          </Button>
        )}
        <Button type="button" onClick={connect} data-fn-tip="查看当前项目的 ProjectKit 接入与本人连接">
          <SquareTerminal />
          ProjectKit
        </Button>
      </div>
      {error && <Feedback id={notice}>{error}</Feedback>}
      {!!count && (
        <Feedback tone="success">已发起下载，含 {count} 份资产。解压后运行 restore.mjs 还原。</Feedback>
      )}
    </div>
  )
}
