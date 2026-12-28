import * as Popover from '@radix-ui/react-popover'
import { Activity, RefreshCw } from 'lucide-react'
import { LastCheck, ServiceName, ServiceState, useServiceHealth } from '@/components/serviceHealth'
import { ActionTips } from '@/components/ui/ActionTips'
import { Button } from '@/components/ui/button'
import { Feedback } from '@/components/ui/feedback'

export function ServicePopover({ identity }: { identity: boolean }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="login-service-trigger">
        <Activity aria-hidden size={16} />
        服务状态
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          className="login-service-panel"
          aria-label="服务状态"
        >
          <ServiceSummary identity={identity} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

// Mount the query only while the popover is open.
function ServiceSummary({ identity }: { identity: boolean }) {
  const { data, connected, checking, refresh, checkedAt } = useServiceHealth(identity, true)
  const warning = connected
    ? data.find((service) => service.kind === 'warning')?.info
    : '浏览器离线，请检查网络连接。'
  return (
    <>
      <ActionTips />
      <div className="service-heading" data-fn>
        <strong>服务状态</strong>
        <Button
          type="button"
          variant="subtle"
          size="compact"
          data-fn-tip={!connected ? '联网后可刷新' : checking ? '正在检查服务状态' : '重新检查服务状态'}
          disabled={!connected || checking}
          onClick={() => void refresh()}
        >
          <RefreshCw className={checking ? 'motion-safe:animate-spin' : ''} aria-hidden />
          {checking ? '检查中' : '刷新'}
        </Button>
      </div>
      <ul aria-live="polite" aria-busy={checking}>
        {data.map((service) => (
          <li key={service.name}>
            <ServiceName service={service} />
            <ServiceState service={service} />
          </li>
        ))}
      </ul>
      {warning && <Feedback tone="warning">{warning}</Feedback>}
      <LastCheck time={checkedAt} />
    </>
  )
}
