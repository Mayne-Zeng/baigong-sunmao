import { createColumnHelper, flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table'
import { RefreshCw } from 'lucide-react'
import { PageHeader } from '@/shared/ui'
import { Button } from './ui/button'
import { LastCheck, ServiceName, ServiceState, useServiceHealth, type Service } from './serviceHealth'

const column = createColumnHelper<Service>()
const columns = [
  column.accessor('name', {
    header: '服务',
    cell: ({ row }) => <ServiceName service={row.original} />,
  }),
  column.accessor('state', {
    header: '状态',
    cell: ({ row }) => <ServiceState service={row.original} />,
  }),
  column.accessor('info', { header: '说明' }),
]

export function ServiceStatus({
  embedded = false,
  identity = false,
}: { embedded?: boolean; identity?: boolean } = {}) {
  const { data, connected, checking, refresh, checkedAt } = useServiceHealth(identity)
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() })
  return (
    <section className="services" aria-label="服务状态检查">
      <PageHeader
        level={embedded ? 2 : 1}
        title="服务状态"
        subtitle={embedded ? undefined : '检查工作台后端及依赖的连接状态。'}
      >
        <div className="flex items-center gap-4">
          <LastCheck time={checkedAt} />
          <Button variant="outline" disabled={!connected || checking} onClick={() => void refresh()}>
            <RefreshCw className={checking ? 'motion-safe:animate-spin' : ''} />
            {!connected ? '浏览器离线' : checking ? '检查中' : '重新检查'}
          </Button>
        </div>
      </PageHeader>
      <div className="panel table-list" aria-live="polite" aria-busy={checking}>
        <table aria-label="服务状态">
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((h) => (
                  <th key={h.id} scope="col">
                    {flexRender(h.column.columnDef.header, h.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
