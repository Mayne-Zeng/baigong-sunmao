import { useSettingsDraft } from './useSettingsDraft'
import {
  UserRound,
  Activity,
  BookOpenCheck,
  Boxes,
  Settings2,
  SlidersHorizontal,
  UsersRound,
} from 'lucide-react'
import { Link, useLocation } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { State, PageHeader, Panel } from '@/shared/ui'
import { Feedback } from '@/components/ui/feedback'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { useConfirm } from '@/components/ui/confirm'
import { CommandForm, Input } from '@/work/Forms'
import { Logs } from './History'
import { useWork } from '@/work/Session'
import { durations } from './model'
import './settings.css'

const Profile = lazy(() => import('./Profile').then((m) => ({ default: m.Profile })))
const Accounts = lazy(() => import('./Accounts'))
const Models = lazy(() => import('./Models'))
const Services = lazy(() => import('@/components/ServiceStatus').then((m) => ({ default: m.ServiceStatus })))
const sections = [
  { key: 'profile', title: '个人中心', icon: UserRound, admin: false },
  { key: 'accounts', title: '账号管理', icon: UsersRound, admin: true },
  { key: 'models', title: '供应商与模型', icon: Boxes, admin: true },
  { key: 'policy', title: '模型策略', icon: SlidersHorizontal, admin: true },
  { key: 'workspace', title: '工作台配置', icon: Settings2, admin: false },
  { key: 'services', title: '服务状态', icon: Activity, admin: false },
  { key: 'audit', title: '操作记录', icon: BookOpenCheck, admin: false },
]
export default function Settings({ area: requested }: { area: string }) {
  const hash = useLocation({ select: (l) => l.hash })
  const legacyActivity = requested === 'profile' && hash === 'activity'
  const area = legacyActivity ? 'audit' : requested
  const mine = legacyActivity || hash === 'mine'
  const { a, w } = useWork()
  const allowed = sections.filter(
    (section) => (!section.admin || a.admin) && (!w.identity || !['models', 'policy'].includes(section.key)),
  )
  return (
    <div className="settings-page">
      <PageHeader title="设置" />
      <nav className="settings-tabs" aria-label="系统设置分区">
        {allowed.map(({ key, title, icon: Icon }) => (
          <Link
            key={key}
            data-selected={area === key || undefined}
            aria-current={area === key ? 'page' : undefined}
            {...(key === 'accounts'
              ? { to: '/accounts' as const }
              : key === 'profile'
                ? { to: '/profile' as const }
                : { to: '/settings/$area' as const, params: { area: key } })}
          >
            <Icon size={16} aria-hidden />
            {title}
          </Link>
        ))}
      </nav>
      <Suspense fallback={<State />}>
        {!allowed.some((item) => item.key === area) ? (
          <Feedback>当前设置不可用，请核对地址或管理权限。</Feedback>
        ) : area === 'profile' ? (
          <Profile />
        ) : area === 'accounts' ? (
          <Accounts />
        ) : area === 'workspace' ? (
          <Configuration />
        ) : area === 'services' ? (
          <Services embedded identity={w.identity} />
        ) : area === 'audit' ? (
          <Logs key={a.id + String(a.admin) + String(mine)} initialMine={mine} />
        ) : (
          <Models key={area} policy={area === 'policy'} />
        )}
      </Suspense>
    </div>
  )
}
function Configuration() {
  const { a, w, sign, busy } = useWork()
  const draft = useSettingsDraft()
  const c = w.config
  const confirmReset = useConfirm()
  return (
    <div className="stack settings-config">
      <PageHeader title="工作台信息" level={2} />
      <Panel title="基本配置" action={<small>{a.admin ? '对工作区所有成员生效' : '仅管理员可修改'}</small>}>
        {a.admin ? (
          <CommandForm
            onSaved={draft.committed}
            op="workspaceConfig"
            label="保存配置"
            checks={{
              name: (value) => (value.length > 24 ? '工作台名称最多 24 个字符。' : undefined),
              announcement: (value) => (value.length > 120 ? '公告最多 120 个字符。' : undefined),
            }}
          >
            <Input {...draft.field('name', c.name)} label="工作台名称" />
            <Select
              field
              aria-label="会话有效期"
              {...draft.field('sessionMinutes', String(c.sessionMinutes))}
            >
              {durations.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes < 60 ? minutes + ' 分钟' : minutes / 60 + ' 小时'}
                </option>
              ))}
            </Select>
            <Input {...draft.field('announcement', c.announcement)} label="工作台公告" optional />
            <small>名称显示在顶部导航。公告留空即可关闭，新的会话时长从下次登录开始生效。</small>
          </CommandForm>
        ) : (
          <dl>
            <dt>工作台名称</dt>
            <dd>{c.name}</dd>
            <dt>会话有效期</dt>
            <dd>{c.sessionMinutes} 分钟</dd>
            <dt>工作台公告</dt>
            <dd>{c.announcement || '无'}</dd>
          </dl>
        )}
      </Panel>
      <Panel title="登录方式">
        <div className="line">
          个人账号<span className="chip green">已启用</span>
        </div>
        <div className="line">
          企业登录<small>暂未开放</small>
        </div>
      </Panel>
      {a.admin && w.identity && (
        <Panel title="预置账号入口">
          <CommandForm
            op="setPolicy"
            disabled={w.policyHeld}
            data={{ enabled: String(!w.presetEnabled) }}
            label={w.presetEnabled ? '关闭入口' : '开启入口'}
            danger={w.presetEnabled}
            confirm={async () =>
              !w.presetEnabled ||
              (await confirmReset({
                title: '关闭预置账号入口？',
                detail: '所有预置账号的工作台会话将失效，个人账号可继续使用。',
                action: '关闭入口',
              }))
            }
          >
            <span>
              {w.policyHeld ? '限制待核，已暂停预置登录' : w.presetEnabled ? '已开启' : '已关闭'} ·
              首次登录必须修改密码
            </span>
          </CommandForm>
        </Panel>
      )}
      {a.admin && !w.identity && (
        <Panel title="演示环境">
          <div className="line">
            <div>
              <b>复位本机样本</b>
              <p>清除当前浏览器的合成工作区，恢复初始设置并退出登录。</p>
            </div>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                if (
                  await confirmReset({
                    title: '复位本机样本？',
                    detail: '当前浏览器的合成数据和改动将被清除。复位后将退出登录，账号恢复为本机初始状态。',
                    action: '复位并退出',
                  })
                )
                  sign('reset')
              }}
            >
              复位本机样本
            </Button>
          </div>
        </Panel>
      )}
    </div>
  )
}
