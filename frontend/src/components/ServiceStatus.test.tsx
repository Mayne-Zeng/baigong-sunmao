import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { ServiceStatus } from './ServiceStatus'

function show() {
  const client = new QueryClient()
  render(<QueryClientProvider client={client}><ServiceStatus /></QueryClientProvider>)
}

function response(status: string, code: number) {
  return Response.json({ status, assistant: 'UNAVAILABLE' }, { status: code })
}

it('区分未配置、服务故障和恢复，断开时不保留过期的就绪状态', async () => {
  const user = userEvent.setup()
  const requests = vi.fn().mockResolvedValueOnce(response('UNCONFIGURED', 503))
    .mockResolvedValueOnce(response('UP', 200)).mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(response('DOWN', 503))
  vi.stubGlobal('fetch', requests)
  show()
  expect(await screen.findByText('未配置')).toBeVisible()
  expect(screen.getByText('未接入')).toBeVisible()
  for (const state of ['已就绪', '连接失败', '连接异常']) {
    await user.click(screen.getByRole('button', { name: '重新检查' }))
    expect(await screen.findByText(state)).toBeVisible()
    if (state !== '已就绪') expect(screen.queryByText('已就绪')).not.toBeInTheDocument()
  }
  expect(requests).toHaveBeenCalledTimes(4)
})

it('拒绝把伪成功响应显示为就绪', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response('UP', 503)))
  show()
  expect(await screen.findByText('连接失败')).toBeVisible()
})
