import { Feedback } from '@/components/ui/feedback'
import { useState, useSyncExternalStore } from 'react'
import { types, allowed, readPolicy, decode, mergePolicy, type HostPolicy, type OutputKind } from './returnPolicy'
import { Button } from '@/components/ui/button'

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener)
  window.addEventListener('sunmao-host-changed', listener)
  return () => {
    window.removeEventListener('storage', listener)
    window.removeEventListener('sunmao-host-changed', listener)
  }
}
export function useHost(key: string) {
  return decode(useSyncExternalStore(subscribe, () => readPolicy(key)))
}
export function HostControls({ storageKey, kind }: { storageKey: string; kind: OutputKind }) {
  const config = useHost(storageKey)
  const [error, fail] = useState('')
  const save = (patch: Partial<HostPolicy>) => {
    try {
      localStorage.setItem(storageKey, mergePolicy(readPolicy(storageKey), patch))
      window.dispatchEvent(new Event('sunmao-host-changed'))
      fail('')
    } catch {
      fail('无法更新本机配置，原设置未覆盖。')
    }
  }
  return (
    <details className="review-source">
      <summary>工程回传设置　{config.installed ? (config.enabled ? '已启用' : '已停用') : '未安装'}</summary>
      <p>仅模拟当前人员和当前实例的宿主开关，不修改实际插件。停用和卸载保留既有规则，重新安装时继续使用。</p>
      <div className="actions" data-fn>
        {config.installed ? (
          <>
            <Button variant="outline" onClick={() => save({ enabled: !config.enabled })}>
              {config.enabled ? '停用本机回传' : '启用本机回传'}
            </Button>
            <Button variant="outline" onClick={() => save({ installed: false, enabled: false })}>
              模拟卸载
            </Button>
          </>
        ) : (
          <Button onClick={() => save({ installed: true, enabled: true })}>模拟安装</Button>
        )}
      </div>
      <fieldset disabled={!config.enabled || !config.installed} className="tool-permissions">
        <legend>允许进入确认步骤的成果</legend>
        <label>
          <input type="checkbox" checked={config.allow} onChange={(e) => save({ allow: e.target.checked })} />{' '}
          工程允许回传
        </label>
        {(Object.keys(types) as OutputKind[]).map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={!config.blocked.includes(k)}
              onChange={(e) =>
                save({
                  blocked: e.target.checked
                    ? config.blocked.filter((x) => x !== k)
                    : [...new Set([...config.blocked, k])],
                })
              }
            />{' '}
            允许{types[k]}回传
          </label>
        ))}
      </fieldset>
      <p>{allowed(config, kind) ? '还需核实个人许可、原件与本次确认。' : '所选成果不会发送。'}</p>
      {error && <Feedback>{error}</Feedback>}
    </details>
  )
}
